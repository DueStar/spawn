"""Add the games' moves, level-up learnsets and type chart (via PokeAPI) for the chat's wild battle scenes.

Usage:  python -I tools/fetch-pokemon-moves.py <project-root>

  types    the 18 battle types: names (ko, en, ja) and the damage multipliers between them
  moves    every move some species learns by level (and the moves an evolution needs): names (ko, en, ja), type, power, class (physical / special / status)
  learn    species id -> [[move id, level], ...]: what it learns by level-up in the newest game that has it
           (a species the newest games lack is read from an older game; levels as that game gave them)
  speed    species id -> base speed (copied from server/pokemon-data.json)

Writes server/battle-data.json (src/chat/battle.ts reads it when a battle scene is shown; it is not in the app bundle's
first load). Only level-up moves that exist as moves with a power or a status class are kept; a move with no name in a
language falls back to English.
"""
import json
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(sys.argv[1]).resolve()
UA = {"User-Agent": "Mozilla/5.0 (spawn data fetch)"}
API = "https://pokeapi.co/api/v2"
LANGS = ("ko", "en", "ja")
# newest game first: the level-up list of a species is read from the first of these that has one
GROUPS = [
    "scarlet-violet", "sword-shield", "ultra-sun-ultra-moon", "sun-moon", "omega-ruby-alpha-sapphire", "x-y",
    "black-2-white-2", "black-white", "heartgold-soulsilver", "platinum", "diamond-pearl", "firered-leafgreen",
    "emerald", "ruby-sapphire", "crystal", "gold-silver", "yellow", "red-blue",
]
BATTLE_TYPES = ["normal", "fighting", "flying", "poison", "ground", "rock", "bug", "ghost", "steel", "fire", "water",
                "grass", "electric", "psychic", "ice", "dragon", "dark", "fairy"]
CLASS = {"physical": "p", "special": "s", "status": "x"}


def get(url: str, tries: int = 6):
    for i in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30) as r:
                return json.loads(r.read())
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(1.5 * (i + 1))


def names_of(entry) -> list:
    by = {n["language"]["name"]: n["name"] for n in entry.get("names", [])}
    en = by.get("en") or entry.get("name", "")
    return [by.get(code) or en for code in LANGS]


def learnset(dex_id: int):
    """[[move id, level], ...] by level-up, from the newest game that has any"""
    pk = get(f"{API}/pokemon/{dex_id}/")
    per = {}
    for m in pk["moves"]:
        mid = int(m["move"]["url"].rstrip("/").rsplit("/", 1)[1])
        for d in m["version_group_details"]:
            if d["move_learn_method"]["name"] != "level-up":
                continue
            per.setdefault(d["version_group"]["name"], []).append([mid, d["level_learned_at"]])
    for g in GROUPS:
        if per.get(g):
            moves = sorted(per[g], key=lambda x: (x[1], x[0]))
            return dex_id, moves
    return dex_id, []


def move(mid: int):
    m = get(f"{API}/move/{mid}/")
    return mid, {
        "n": names_of(m),
        "t": BATTLE_TYPES.index(m["type"]["name"]) if m["type"]["name"] in BATTLE_TYPES else 0,
        "p": m["power"] or 0,
        "c": CLASS.get(m["damage_class"]["name"], "x"),
    }


def type_entry(name: str):
    t = get(f"{API}/type/{name}/")
    rel = t["damage_relations"]
    row = {}
    for key, mult in (("double_damage_to", 2), ("half_damage_to", 0.5), ("no_damage_to", 0)):
        for x in rel[key]:
            if x["name"] in BATTLE_TYPES:
                row[BATTLE_TYPES.index(x["name"])] = mult
    return name, names_of(t), row


def main():
    with ThreadPoolExecutor(max_workers=12) as ex:
        types = list(ex.map(type_entry, BATTLE_TYPES))
        learn = dict(ex.map(learnset, range(1, 1026)))
        # plus the moves an evolution needs (server/pokemon-data.json evolveMove, by fetch-pokemon-evolution.py):
        # 하트비늘 (상점) can remember one the species never learns by level
        need = {r["evolveMove"] for r in json.loads((ROOT / "server" / "pokemon-data.json").read_text(encoding="utf-8")) if r.get("evolveMove")}
        move_ids = sorted({mid for lst in learn.values() for mid, _ in lst} | need)
        moves = dict(ex.map(move, move_ids))
    # a move with no power and no battle class (rare data holes) is of no use to a scene: keep status moves, drop the rest
    for lst in learn.values():
        lst[:] = [x for x in lst if x[0] in moves]
    out = {
        "types": [{"id": BATTLE_TYPES[i], "n": types[i][1]} for i in range(len(BATTLE_TYPES))],
        "chart": [[types[a][2].get(d, 1) for d in range(len(BATTLE_TYPES))] for a in range(len(BATTLE_TYPES))],
        "moves": {str(k): v for k, v in moves.items()},
        "learn": {str(k): v for k, v in learn.items()},
        # base speed (from server/pokemon-data.json, fetched by fetch-pokemon-stats.py): who moves first
        "speed": {str(r["id"]): r.get("speed", 50) for r in json.loads((ROOT / "server" / "pokemon-data.json").read_text(encoding="utf-8"))},
    }
    (ROOT / "server" / "battle-data.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    empty = [k for k, v in learn.items() if not v]
    print(f"ok: {len(types)} types, {len(moves)} moves, {len(learn)} species ({len(empty)} with no level-up move: {empty[:10]})")


if __name__ == "__main__":
    main()
