import os
import unittest
from unittest.mock import Mock, patch

os.environ.setdefault('DATABASE_URL', 'postgresql://unused')

from psycopg.rows import dict_row
from app import event_proposals


class Connection:
    """Keep the driver signature strict so cursor options cannot leak into execute."""

    def __init__(self):
        self.result = Mock()
        self.cursor = Mock(return_value=self.result)
        self.result.execute.return_value = self.result
        self.writes = []

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass

    def execute(self, query, params=None):
        self.writes.append((query, params))
        return self.result


class ProposalTests(unittest.TestCase):
    def setUp(self):
        self.conn = Connection()
        self.db = patch.object(event_proposals, 'get_db', return_value=self.conn)
        self.db.start()
        self.addCleanup(self.db.stop)

    def test_list_uses_dictionary_cursor(self):
        self.conn.result.fetchall.return_value = [{'id': 'proposal'}]
        self.assertEqual(event_proposals.list_proposals(), [{'id': 'proposal'}])
        self.conn.cursor.assert_called_once_with(row_factory=dict_row)

    def test_approval_and_rejection_use_dictionary_cursor(self):
        proposal = dict(id='proposal', status='pending', title='Event', description='Text',
                        event_date='2026-12-25', event_time='20:00', location='Bar')
        for decision in ('approve', 'reject'):
            with self.subTest(decision=decision):
                self.conn.writes.clear()
                self.conn.result.fetchone.return_value = proposal
                result = event_proposals.moderate('proposal', decision)
                self.assertEqual(result['status'], 'approved' if decision == 'approve' else 'rejected')
                inserts = [query for query, params in self.conn.writes if 'INSERT INTO events' in query]
                self.assertEqual(len(inserts), int(decision == 'approve'))
                self.conn.cursor.assert_called_with(row_factory=dict_row)


if __name__ == '__main__':
    unittest.main()
