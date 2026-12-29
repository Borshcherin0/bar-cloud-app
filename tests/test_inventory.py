import os
import sqlite3
import unittest
from unittest.mock import patch

os.environ.setdefault('DATABASE_URL', 'postgresql://unused')

from fastapi import HTTPException
from app import inventory


class Cursor:
    def __init__(self, cursor):
        self.cursor = cursor

    def execute(self, query, params=()):
        # SQLite exercises the stock arithmetic; PostgreSQL locking is not emulated.
        query = query.replace('FOR UPDATE OF s', '').replace('FOR UPDATE', '').replace('%s', '?')
        self.cursor.execute(query, params)
        return self

    def fetchone(self):
        return self.cursor.fetchone()

    def fetchall(self):
        return self.cursor.fetchall()


class Database:
    def __init__(self):
        self.conn = sqlite3.connect(':memory:')
        self.conn.row_factory = sqlite3.Row
        self.conn.executescript('''
            CREATE TABLE ingredients (id TEXT PRIMARY KEY, volume NUMERIC, unit TEXT);
            CREATE TABLE ingredient_stock (
                id TEXT PRIMARY KEY, ingredient_id TEXT, volume NUMERIC,
                is_unlimited BOOLEAN, updated_at TEXT
            );
            CREATE TABLE drink_ingredients (drink_id TEXT, ingredient_id TEXT, volume NUMERIC);
            INSERT INTO ingredients VALUES ('ingredient', 700, 'мл');
            INSERT INTO ingredient_stock VALUES ('stock', 'ingredient', 250, false, NULL);
            INSERT INTO drink_ingredients VALUES ('drink', 'ingredient', 50);
        ''')

    def __enter__(self):
        return self

    def __exit__(self, exc_type, *args):
        if exc_type:
            self.conn.rollback()
        else:
            self.conn.commit()

    def cursor(self, row_factory=None):
        return Cursor(self.conn.cursor())

    def commit(self):
        self.conn.commit()


class RestockTests(unittest.TestCase):
    def setUp(self):
        self.db = Database()
        self.addCleanup(self.db.conn.close)
        mock_db = patch.object(inventory, 'get_db', return_value=self.db)
        mock_db.start()
        self.addCleanup(mock_db.stop)

    def test_one_click_adds_one_package_and_repeated_click_adds_another(self):
        self.assertEqual(inventory.add_stock_package('stock')['volume'], 950)
        self.assertEqual(inventory.add_stock_package('stock')['volume'], 1650)

    def test_uses_current_configured_package_size(self):
        self.db.conn.execute("UPDATE ingredients SET volume = 1000 WHERE id = 'ingredient'")
        result = inventory.add_stock_package('stock')
        self.assertEqual(result['added_volume'], 1000)
        self.assertEqual(result['volume'], 1250)
        self.assertEqual(result['unit'], 'мл')

    def test_zero_and_null_stock_can_be_replenished(self):
        for volume in (0, None):
            self.db.conn.execute("UPDATE ingredient_stock SET volume = ?", (volume,))
            self.assertEqual(inventory.add_stock_package('stock')['volume'], 700)

    def test_invalid_package_sizes_are_rejected(self):
        for volume in (0, -100, None, float('inf')):
            with self.subTest(volume=volume):
                self.db.conn.execute('UPDATE ingredients SET volume = ?', (volume,))
                self.db.commit()
                with self.assertRaises(HTTPException) as error:
                    inventory.add_stock_package('stock')
                self.assertEqual(error.exception.status_code, 422)
                stock = self.db.conn.execute('SELECT volume FROM ingredient_stock').fetchone()
                self.assertEqual(stock[0], 250)

    def test_unlimited_and_unknown_stock_are_rejected(self):
        self.db.conn.execute('UPDATE ingredient_stock SET is_unlimited = true')
        self.db.commit()
        for stock_id, status in (('stock', 409), ('missing', 404)):
            with self.assertRaises(HTTPException) as error:
                inventory.add_stock_package(stock_id)
            self.assertEqual(error.exception.status_code, status)

    def test_orders_consume_and_return_replenished_stock(self):
        inventory.add_stock_package('stock')
        inventory.consume_ingredients_for_order(self.db, 'drink')
        self.assertEqual(self.db.conn.execute('SELECT volume FROM ingredient_stock').fetchone()[0], 900)
        inventory.return_ingredients_for_order(self.db, 'drink')
        self.assertEqual(self.db.conn.execute('SELECT volume FROM ingredient_stock').fetchone()[0], 950)
