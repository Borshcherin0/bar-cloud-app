import hashlib
import secrets
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from pydantic import BaseModel, Field
from psycopg.rows import dict_row

from app.database import get_db
from app.tournaments import require_session

router = APIRouter(prefix='/api/santa', tags=['santa'])


def init_santa():
    with get_db() as conn:
        conn.execute('''CREATE TABLE IF NOT EXISTS santa_games (
            id TEXT PRIMARY KEY, title TEXT NOT NULL, budget TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'open', created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )''')
        conn.execute('''CREATE TABLE IF NOT EXISTS santa_players (
            id TEXT PRIMARY KEY, game_id TEXT NOT NULL REFERENCES santa_games(id),
            name TEXT NOT NULL, wish TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
            recipient_id TEXT REFERENCES santa_players(id),
            UNIQUE(game_id, name)
        )''')


class Game(BaseModel):
    title: str = Field(min_length=1, max_length=150)
    budget: str = Field(min_length=1, max_length=200)


class Player(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    wish: str = Field(default='', max_length=2000)


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def draw_pairs(ids):
    shuffled = list(ids)
    if len(shuffled) < 3:
        raise HTTPException(409, 'Для жеребьёвки нужны минимум три участника')
    secrets.SystemRandom().shuffle(shuffled)
    return list(zip(shuffled, shuffled[1:] + shuffled[:1]))


@router.get('')
def games(response: Response):
    response.headers['Cache-Control'] = 'no-store'
    with get_db() as conn:
        return conn.cursor(row_factory=dict_row).execute('''SELECT g.id, g.title, g.budget, g.status, count(p.id) AS participants
            FROM santa_games g LEFT JOIN santa_players p ON p.game_id = g.id
            GROUP BY g.id ORDER BY g.created_at DESC''').fetchall()


@router.post('', dependencies=[Depends(require_session)])
def create_game(data: Game):
    if not data.title.strip() or not data.budget.strip():
        raise HTTPException(422, 'Укажи название и бюджет')
    game_id = str(uuid.uuid4())
    with get_db() as conn:
        conn.execute('INSERT INTO santa_games (id,title,budget) VALUES (%s,%s,%s)',
                     (game_id, data.title.strip(), data.budget.strip()))
    return {'id': game_id}


@router.post('/{game_id}/join')
def join(game_id: str, data: Player):
    name = data.name.strip()
    if not name:
        raise HTTPException(422, 'Укажи имя')
    token = secrets.token_urlsafe(32)
    with get_db() as conn:
        game = conn.execute('SELECT status FROM santa_games WHERE id = %s FOR UPDATE', (game_id,)).fetchone()
        if not game:
            raise HTTPException(404, 'Игра не найдена')
        if game[0] != 'open':
            raise HTTPException(409, 'Регистрация завершена')
        duplicate = conn.execute('SELECT 1 FROM santa_players WHERE game_id = %s AND lower(name) = lower(%s)',
                                 (game_id, name)).fetchone()
        if duplicate:
            raise HTTPException(409, 'Это имя уже занято. Добавь фамилию или ник')
        conn.execute('INSERT INTO santa_players (id,game_id,name,wish,token_hash) VALUES (%s,%s,%s,%s,%s)',
                     (str(uuid.uuid4()), game_id, name, data.wish.strip(), token_hash(token)))
    return {'token': token}


@router.get('/{game_id}/me')
def me(game_id: str, response: Response, authorization: Optional[str] = Header(None)):
    response.headers['Cache-Control'] = 'no-store'
    token = (authorization or '').removeprefix('Bearer ')
    with get_db() as conn:
        player = conn.cursor(row_factory=dict_row).execute('''SELECT p.name, p.wish, r.name AS recipient_name, r.wish AS recipient_wish
            FROM santa_players p LEFT JOIN santa_players r ON r.id = p.recipient_id
            WHERE p.game_id = %s AND p.token_hash = %s''', (game_id, token_hash(token))).fetchone()
    if not player:
        raise HTTPException(403, 'Личный код не найден')
    return player


@router.put('/{game_id}/me')
def edit_wish(game_id: str, data: Player, authorization: Optional[str] = Header(None)):
    token = (authorization or '').removeprefix('Bearer ')
    with get_db() as conn:
        game = conn.execute('SELECT status FROM santa_games WHERE id = %s FOR UPDATE', (game_id,)).fetchone()
        if not game or game[0] != 'open':
            raise HTTPException(409, 'Пожелания можно менять до жеребьёвки')
        player = conn.execute('UPDATE santa_players SET wish = %s WHERE game_id = %s AND token_hash = %s RETURNING id',
                              (data.wish.strip(), game_id, token_hash(token))).fetchone()
        if not player:
            raise HTTPException(403, 'Личный код не найден')
    return {'ok': True}


@router.post('/{game_id}/draw', dependencies=[Depends(require_session)])
def draw(game_id: str):
    with get_db() as conn:
        game = conn.execute('SELECT status FROM santa_games WHERE id = %s FOR UPDATE', (game_id,)).fetchone()
        if not game:
            raise HTTPException(404, 'Игра не найдена')
        if game[0] != 'open':
            raise HTTPException(409, 'Жеребьёвка уже проведена')
        ids = [row[0] for row in conn.execute('SELECT id FROM santa_players WHERE game_id = %s', (game_id,)).fetchall()]
        for giver, recipient in draw_pairs(ids):
            conn.execute('UPDATE santa_players SET recipient_id = %s WHERE id = %s', (recipient, giver))
        conn.execute("UPDATE santa_games SET status = 'drawn' WHERE id = %s", (game_id,))
    return {'ok': True}
