#!/usr/bin/env python3
"""Write the adventure that comes with the app: "The Quiet Bell".

Everything in it is original: the story, the names and the maps. Its monsters
are the System Reference Document 5.2.1's, named by their names there, and its
maps use the app's own ground and scenery. The four ready characters are read
from `sample-adventure-characters.json` beside this file: the choices the
guided builder takes, in one class and, for a gestalt table, in two.

    python3 scripts/sample-adventure.py

writes backend/src/adventures/data/the-quiet-bell.json. The test beside that
folder imports the file, builds the characters and adds up each fight.

Squares count from the bottom-left, x to the east and y to the north, as in
the app. Walls are written by the corners of squares in the same way.
"""

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE.parent / "backend/src/adventures/data/the-quiet-bell.json"
GRID = 50
GROUNDS = ["none", "grass", "dirt", "stone", "cobble", "sand", "water", "snow", "wood", "lava"]
# Scenery that closes its squares, and what each piece covers, as utils/mapScene.ts has them.
BLOCKS = {"oak", "pine", "birch", "deadTree", "rocks", "boulder", "houseSmall", "houseLarge", "tower", "ruin", "wall", "fence", "well", "cart", "statue", "bookshelf"}


class Board:
    def __init__(self, name, cols, rows, ground, **light):
        self.name, self.cols, self.rows = name, cols, rows
        self.ground = [GROUNDS.index(ground)] * (cols * rows)
        self.heights = [0] * (cols * rows)
        self.difficult = [0] * (cols * rows)
        self.props, self.walls, self.lights, self.tokens, self.revealed = [], [], [], [], []
        self.cliff = 0
        self.light = {"lightingEnabled": False, "fogEnabled": False, "globalIllumination": True, "explorationEnabled": False, **light}

    def squares(self, x0, y0, x1, y1):
        """The squares of a rectangle, both corners included."""
        return [y * self.cols + x for y in range(max(0, y0), min(self.rows, y1 + 1)) for x in range(max(0, x0), min(self.cols, x1 + 1))]

    def paint(self, ground, *box, difficult=False):
        for s in self.squares(*box):
            self.ground[s] = GROUNDS.index(ground)
            self.difficult[s] = 1 if difficult or ground == "water" else 0

    def raise_to(self, height, *box):
        for s in self.squares(*box):
            self.heights[s] = height

    def put(self, kind, *places, tint=None, turn=0):
        for x, y in places:
            prop = {"id": f"p{len(self.props) + 1}", "kind": kind, "x": x, "y": y, "turn": turn}
            if tint:
                prop["tint"] = tint
            if kind in BLOCKS:
                prop["blocks"] = True
            self.props.append(prop)

    def wall(self, *points, kind="wall"):
        """A wall along a list of corners."""
        for (x1, y1), (x2, y2) in zip(points, points[1:]):
            self.walls.append({"x1": x1 * GRID, "y1": round((self.rows - y1) * GRID), "x2": x2 * GRID, "y2": round((self.rows - y2) * GRID), "type": kind})

    def lamp(self, x, y, bright, dim, color="#ffcc66"):
        """A light in the middle of a square."""
        self.lights.append({"x": x * GRID + GRID // 2, "y": (self.rows - y) * GRID - GRID // 2, "brightRadius": bright, "dimRadius": dim, "color": color, "enabled": True})

    def reveal(self, *box):
        for s in self.squares(*box):
            x, y = s % self.cols, s // self.cols
            self.revealed.append((self.rows - 1 - y) * self.cols + x)

    def stand(self, creature, x, y, name=None, hidden=False, side="hostile", facing=2, notes=None, look=None):
        token = {"name": name or creature, "creature": creature, "type": "npc", "x": x, "y": y, "visible": not hidden, "disposition": side, "facing": facing}
        if notes:
            token["notes"] = notes
        if look:
            token["figure"] = look
        self.tokens.append(token)

    def file(self):
        # Creatures of one kind are told apart by number, as the creature library does it.
        for name in {t["name"] for t in self.tokens}:
            same = [t for t in self.tokens if t["name"] == name]
            if len(same) > 1:
                for i, token in enumerate(same, 1):
                    token["name"] = f"{name} {i}"
        out = {"name": self.name, "width": self.cols, "height": self.rows, "gridSize": GRID, "feetPerSquare": 5, "diagonalRule": "flat", **self.light}
        out["scene"] = {"ground": self.ground, "props": self.props}
        if any(self.heights):
            out["heights"] = self.heights
        if any(self.difficult):
            out["difficult"] = self.difficult
        if self.cliff:
            out["cliff"] = self.cliff
        out.update(walls=self.walls, lights=self.lights)
        if self.revealed:
            out["revealed"] = sorted(set(self.revealed))
        out["tokens"] = self.tokens
        return out


def person(colours, **parts):
    """A figure of our own: what a renamed creature looks like to the players, who are sent only its name."""
    return {"kind": "made", "recipe": {"v": 1, "parts": {"body": "folk", **parts}, "colours": colours}}


REEVE = person({"outfit": "#6b4a34", "under": "#eadfc6", "trim": "#dcae4a", "skin": "#c98d62", "hair": "#9b999e", "cloak": "#3d6b4a"}, build="broad", hair="short", outfit="coat", beard="full", face="stern", cloak="cape")
WEAVER = person({"outfit": "#8a3f6d", "under": "#eadfc6", "trim": "#c97b86", "skin": "#875334", "hair": "#2b2430"}, hair="braid", outfit="dress", face="calm")
FERRYMAN = person({"outfit": "#2f7a7d", "under": "#6b4a34", "trim": "#d19a3a", "skin": "#e6b088", "hair": "#d06f2c"}, hair="tousled", outfit="vest", beard="moustache", face="calm", headwear="cap")
CAPTAIN = person({"outfit": "#7a2f36", "under": "#35304a", "trim": "#d19a3a", "leather": "#56382a", "skin": "#c98d62", "hair": "#2b2430"}, build="broad", headwear="wideHat", armour="leather", outfit="coat", main="scimitar", off="dagger", beard="goatee", face="confident", hair="long")
ABBOT = person({"skin": "#93a3ac", "outfit": "#2f3f4f", "under": "#2e2a38", "hair": "#dfe4e8", "metal": "#6f9c90", "eyes": "#7fd8f0", "cloak": "#23414a", "trim": "#d3e0ea"}, flesh="rot", outfit="robe", hair="long", main="longsword", visage="glow", face="stern", cloak="cloak", headwear="circlet")
SELLA = person({"outfit": "#3c2a4a", "trim": "#6f9c90", "cloak": "#2f4f5a", "under": "#2b2430", "skin": "#d0a78a", "gem": "#3fb0c9", "hair": "#8f4f2b"}, outfit="robe", hair="wavy", main="dagger", off="symbol", face="bold", cloak="cape")


def village():
    """Dusk: the lamps are lit, and what is between them is dim."""
    b = Board("Osier Ford at dusk", 26, 20, "grass", lightingEnabled=True, globalIllumination=False)
    b.paint("dirt", 0, 10, 25, 11)
    b.paint("dirt", 12, 3, 13, 19)
    b.paint("cobble", 8, 8, 17, 13)
    b.paint("cobble", 9, 7, 16, 14)
    b.paint("sand", 0, 3, 25, 3)
    b.paint("sand", 4, 4, 8, 4)
    b.paint("sand", 17, 4, 21, 4)
    b.paint("water", 0, 0, 25, 2)
    b.paint("water", 5, 3, 7, 3)
    b.paint("water", 18, 3, 20, 3)
    b.paint("wood", 12, 1, 13, 3)
    # The bell tower stands on a mound in the north-east, with steps up to it.
    b.raise_to(1, 18, 15, 25, 19)
    b.raise_to(2, 19, 16, 25, 19)
    b.raise_to(3, 20, 17, 25, 19)
    b.put("tower", (22, 17), tint="#8c8f9c")
    b.put("statue", (21, 18))
    b.put("houseLarge", (3, 14), tint="#a5633f")
    b.put("houseSmall", (14, 15), tint="#7f9150")
    b.put("houseSmall", (19, 12), tint="#5f7f9c")
    b.put("houseSmall", (3, 6))
    b.put("houseLarge", (18, 6), tint="#a5633f")
    b.put("well", (10, 12))
    b.put("cart", (15, 8))
    b.put("table", (9, 8))
    b.put("bench", (8, 9), (11, 8))
    b.put("barrel", (17, 9), (8, 13))
    b.put("crate", (17, 8), (14, 13))
    b.put("banner", (11, 14), tint="#3f6f8f")
    lamps = [(9, 13), (16, 13), (9, 7), (16, 7), (3, 12), (23, 12)]
    b.put("lamp", *lamps)
    b.put("fence", (8, 5), (9, 5), (10, 5), (15, 5), (16, 5))
    b.put("oak", (0, 18), (6, 18), (1, 13), (24, 5), (0, 5), (17, 18))
    b.put("birch", (9, 17), (25, 14), (24, 9))
    b.put("bush", (2, 18), (8, 16), (10, 18), (1, 8), (23, 9), (7, 6), (18, 14))
    b.put("tallGrass", (1, 3), (3, 3), (9, 3), (10, 3), (15, 3), (16, 3), (22, 3), (24, 3), (2, 4), (23, 4))
    b.put("flowers", (8, 15), (18, 10), (2, 12), (17, 14), tint="#d9b7e0")
    b.put("stump", (4, 18))
    for x, y in lamps:
        b.lamp(x, y, 4, 8)
    # What is left of the daylight: dim everywhere, bright nowhere.
    for x, y in ((5, 5), (20, 5), (5, 15), (20, 15)):
        b.lamp(x, y, 0, 15, "#8a7fb0")
    b.stand("Commoner", 12, 12, "Reeve Osk Tallow", look=REEVE, side="friendly", notes="Speaks for the village. He sent for the party.")
    b.stand("Commoner", 15, 11, "Villager", look=WEAVER, side="friendly", facing=1)
    b.stand("Commoner", 9, 10, "Villager", look=FERRYMAN, side="friendly", facing=3)
    b.stand("Zombie", 11, 4, facing=0)
    b.stand("Zombie", 14, 4, facing=0)
    b.stand("Zombie", 6, 5, facing=0)
    b.stand("Zombie", 21, 5, facing=0)
    b.stand("Ghoul", 24, 10, hidden=True, facing=3, notes="Comes round the houses from the east at the start of round 2.")
    return b


def bridge():
    """Broad day. The high ground across the river is where the archers wait."""
    b = Board("The Reed Bridge", 30, 18, "grass")
    b.cliff = 3
    b.paint("sand", 12, 0, 18, 17)
    b.paint("water", 13, 0, 16, 17)
    b.paint("water", 14, 0, 17, 5)
    b.paint("sand", 13, 0, 13, 4)
    b.paint("dirt", 0, 8, 29, 9)
    b.paint("wood", 13, 8, 16, 9)
    b.raise_to(1, 19, 11, 29, 17)
    b.raise_to(2, 20, 12, 29, 17)
    b.raise_to(4, 21, 13, 28, 17)
    b.raise_to(5, 23, 15, 28, 17)
    b.raise_to(3, 20, 13, 20, 16)
    b.raise_to(1, 20, 1, 27, 5)
    b.raise_to(2, 21, 2, 26, 4)
    b.raise_to(1, 0, 13, 6, 17)
    b.raise_to(2, 0, 15, 4, 17)
    # The bridge deck stands clear of the water.
    b.raise_to(1, 13, 8, 16, 9)
    b.put("cart", (20, 9))
    b.put("crate", (19, 8), (22, 8))
    b.put("barrel", (22, 9))
    b.put("log", (19, 7), (8, 6))
    b.put("fence", (12, 7), (12, 10), (17, 7), (17, 10))
    b.put("campfire", (25, 7))
    b.put("bench", (24, 7), (26, 7))
    b.put("boulder", (23, 3), (9, 11))
    b.put("rocks", (18, 12), (11, 4), (27, 12), (7, 14))
    b.put("pine", (22, 14), (26, 16), (28, 15), (24, 17), (21, 17), (2, 16), (5, 14), (29, 11), (0, 12))
    b.put("oak", (3, 3), (6, 1), (1, 5), (28, 2), (25, 5), (9, 15), (4, 11))
    b.put("birch", (8, 3), (20, 0), (11, 16))
    b.put("bush", (5, 5), (10, 6), (7, 10), (19, 11), (22, 5), (27, 6), (24, 13), (2, 9))
    b.put("tallGrass", (12, 2), (12, 4), (12, 12), (12, 14), (17, 12), (17, 14), (18, 4), (18, 2), (17, 16))
    b.put("flowers", (6, 11), (3, 7), (28, 7))
    b.stand("Bandit", 19, 9, facing=3)
    b.stand("Bandit", 18, 8, facing=3)
    b.stand("Bandit", 21, 7, facing=3)
    b.stand("Bandit", 20, 6, hidden=True, facing=3, notes="Behind the log. Steps out when the party is on the bridge.")
    b.stand("Scout", 23, 14, hidden=True, facing=3, notes="On the high ground, about 10 feet up. Shoots at whoever is on the bridge.")
    b.stand("Scout", 22, 13, hidden=True, facing=3, notes="On the high ground, about 10 feet up.")
    b.stand("Bandit Captain", 24, 8, "Captain Rusk Fenn", look=CAPTAIN, hidden=True, facing=3, notes="Comes up from the campfire at the start of round 2. Gives up below 15 Hit Points.")
    return b


STONE = "#8f8a80"


def chapel():
    """A ruin under fog: the DM uncovers each room as its door opens."""
    b = Board("The Drowned Chapel", 24, 20, "grass", lightingEnabled=True, globalIllumination=False, fogEnabled=True, explorationEnabled=True)
    b.paint("water", 0, 0, 4, 6)
    b.paint("water", 19, 0, 23, 4)
    b.paint("water", 0, 15, 5, 19)
    b.paint("water", 19, 13, 23, 19)
    b.paint("sand", 5, 0, 5, 5)
    b.paint("dirt", 11, 0, 12, 4)
    b.paint("cobble", 9, 3, 14, 4)
    # Nave, vestry, sacristy, chancel.
    b.paint("stone", 6, 5, 17, 14)
    b.paint("wood", 2, 8, 5, 12)
    b.paint("wood", 18, 6, 21, 10)
    b.paint("stone", 8, 15, 15, 18)
    b.raise_to(1, 8, 14, 15, 14)
    b.raise_to(2, 8, 15, 15, 18)
    # The floor has sunk, and the marsh has come in.
    b.paint("water", 7, 6, 9, 8)
    b.paint("water", 8, 9, 9, 9)
    b.paint("water", 15, 11, 16, 12)
    b.wall((11, 5), (6, 5), (6, 10))
    b.wall((6, 11), (6, 12))
    b.wall((6, 13), (6, 15), (8, 15), (8, 19), (16, 19), (16, 15), (18, 15), (18, 13))
    b.wall((18, 12), (18, 9))
    b.wall((18, 8), (18, 5), (13, 5))
    b.wall((6, 12), (6, 13), kind="window")
    b.wall((18, 12), (18, 13), kind="window")
    b.wall((6, 13), (2, 13), (2, 8), (6, 8))
    b.wall((18, 11), (22, 11), (22, 6), (18, 6))
    b.wall((11, 5), (13, 5), kind="door-closed")
    b.wall((6, 10), (6, 11), kind="door-locked")
    b.wall((18, 8), (18, 9), kind="door-closed")
    b.put("bench", (10, 7), (11, 7), (13, 7), (14, 7), (10, 9), (11, 9), (13, 9), (14, 9), (13, 11), (10, 11), turn=2)
    b.put("statue", (7, 13), (16, 13))
    b.put("wall", (8, 11), (15, 9))
    b.put("rocks", (16, 6), (7, 10))
    b.put("table", (11, 17))
    b.put("stairs", (12, 18))
    b.put("banner", (9, 18), (14, 18), tint="#3f6f8f")
    b.put("bookshelf", (2, 12), (3, 12), (2, 8))
    b.put("table", (3, 10))
    b.put("crate", (21, 10), (20, 10), (21, 6))
    b.put("barrel", (19, 6), (21, 9))
    b.put("deadTree", (6, 2), (17, 2), (1, 10), (22, 12), (7, 17), (17, 17))
    b.put("tallGrass", (5, 4), (4, 7), (18, 4), (6, 16), (18, 14), (8, 1), (15, 1))
    b.put("bush", (3, 14), (20, 5), (14, 1))
    b.put("fence", (8, 3), (15, 3))
    b.put("lamp", (9, 4), (14, 4), (10, 15), (13, 15))
    for x, y in ((9, 4), (14, 4)):
        b.lamp(x, y, 4, 8)
    for x, y in ((10, 15), (13, 15)):
        b.lamp(x, y, 3, 7, "#8fd6c4")
    b.lamp(20, 8, 2, 4, "#ffb35c")
    b.lamp(12, 1, 0, 12, "#8a7fb0")
    b.reveal(0, 0, 23, 4)
    b.stand("Skeleton", 12, 10)
    b.stand("Skeleton", 9, 12)
    b.stand("Skeleton", 14, 12)
    b.stand("Skeleton", 20, 8, hidden=True, facing=3, notes="In the sacristy, on guard over the crates.")
    b.stand("Shadow", 7, 14, hidden=True, notes="Behind the west statue. A Wisdom (Perception) check of DC 14 finds it before it moves.")
    b.stand("Shadow", 16, 14, hidden=True, notes="Behind the east statue.")
    return b


def vault():
    """The cave under the chapel, lit by its own water."""
    b = Board("The Bell Vault", 24, 18, "stone", lightingEnabled=True, globalIllumination=False, explorationEnabled=True)
    b.cliff = 4
    b.paint("water", 7, 3, 17, 14)
    b.paint("stone", 9, 5, 15, 12)
    b.paint("stone", 6, 8, 9, 9)
    b.paint("stone", 15, 11, 18, 12)
    b.raise_to(1, 10, 6, 14, 11)
    b.raise_to(2, 11, 7, 14, 10)
    b.raise_to(3, 12, 8, 13, 9)
    b.raise_to(1, 19, 11, 22, 16)
    b.raise_to(2, 20, 13, 22, 16)
    b.raise_to(2, 1, 13, 5, 16)
    b.raise_to(1, 1, 12, 5, 12)
    outline = [(1, 1), (1, 17), (6, 17), (8, 15), (16, 15), (18, 17), (23, 17), (23, 10), (21, 8), (23, 6), (23, 1), (17, 1), (15, 2), (9, 2), (7, 1), (1, 1)]
    b.wall(*outline)
    # A wall of rock hides the way in from the island.
    # Its ends stop short of the corner, so two creatures there still see each other.
    b.wall((5, 6), (5, 7.7))
    b.wall((5, 10.3), (5, 12))
    b.put("stairs", (1, 9), turn=1)
    b.put("wall", (5, 6), (5, 7), (5, 10), (5, 11))
    b.put("statue", (10, 11), (10, 6))
    b.put("campfire", (12, 9))
    b.put("banner", (14, 11), (14, 6), tint="#2f6f63")
    b.put("rocks", (2, 3), (21, 2), (19, 4), (3, 15), (20, 15), (8, 7), (16, 9))
    b.put("boulder", (17, 6), (2, 13))
    b.put("ruin", (20, 11))
    b.put("barrel", (21, 14), (22, 14))
    b.put("crate", (22, 15), (3, 6))
    b.lamp(12, 9, 3, 7, "#8fd6c4")
    b.lamp(2, 9, 3, 6)
    b.lamp(21, 14, 2, 5, "#ffb35c")
    b.lamp(8, 4, 0, 5, "#4fae9b")
    b.lamp(16, 13, 0, 5, "#4fae9b")
    b.lamp(18, 3, 0, 5, "#4fae9b")
    b.stand("Wight", 13, 9, "The Drowned Abbot", look=ABBOT, facing=3, notes="Fights from the island with his bow until someone reaches him.")
    b.stand("Cultist Fanatic", 13, 11, "Sella Marl", look=SELLA, facing=3, notes="The reeve’s sister. Uses Hold Person first. Can be talked down once the abbot is hurt.")
    b.stand("Zombie", 8, 9, facing=3)
    b.stand("Zombie", 9, 8, facing=3)
    b.stand("Zombie", 19, 13, hidden=True, facing=3, notes="Under the ledge. Wades out at the start of round 3.")
    return b


BOARDS = [village(), bridge(), chapel(), vault()]


def goal(text, secret=False):
    return {"text": text, "secret": secret}


def check(name, dc, note, skill=None, ability=None, save=False):
    out = {"name": name, "kind": "save" if save else "check", "dc": dc, "note": note}
    if skill:
        out["skill"] = skill
    if ability:
        out["ability"] = ability
    return out


SCENES = [
    {
        "name": "The bell that did not ring",
        "map": 0,
        "readAloud": (
            "Every evening for two hundred years a bell has rung over the river at Osier Ford, and every evening the marsh has listened. "
            "Three nights ago the bell fell silent.\n\n"
            "You come in by the west road as the lamps are being lit. A broad man with a reeve’s chain hurries across the square to meet you. "
            "“You came. Good. The clapper was stolen out of the bell, and since then…” He stops. "
            "Down by the landing, something is walking up out of the water. Then something else."
        ),
        "notes": (
            "What is going on: the bell keeps the marsh’s dead asleep. Sella Marl, the reeve’s sister, stole its clapper. The dead abbot under the drowned chapel "
            "promised to give back her son, who drowned last spring. He will not.\n\n"
            "The fight: four Zombies come up from the river, straight for the nearest living creature. The Ghoul is hidden; show it at the start of round 2 as it comes round "
            "the houses from the east. The villagers run indoors on their first turn; take them off the map when they reach a door.\n\n"
            "Afterwards: Reeve Osk Tallow offers 50 GP each to bring the clapper back. The thief’s tracks go west over the Reed Bridge to the old chapel. "
            "He does not say that his sister is missing unless somebody asks or wins his trust (see the challenges). Give the party his two Potions of Healing.\n\n"
            "A Long Rest fits here: the next scene opens in the morning."
        ),
        "entry": [{"x": 3, "y": 10}, {"x": 3, "y": 11}, {"x": 2, "y": 10}, {"x": 2, "y": 11}, {"x": 1, "y": 10}, {"x": 1, "y": 11}],
        "objectives": [
            goal("Protect the people in the square"),
            goal("Find out what became of the bell"),
            goal("Learn that the reeve’s sister, Sella, is missing", secret=True),
        ],
        "challenges": [
            check("Read the tracks in the tower", 12, "Success: one person, in soft shoes, who had the key. The tracks go west.", skill="investigation"),
            check("Win the reeve’s trust", 12, "Success: his sister Sella has not been seen since the bell fell silent. Her boy drowned in spring.", skill="persuasion"),
        ],
    },
    {
        "name": "The Reed Bridge",
        "map": 1,
        "readAloud": (
            "Morning. The west road leaves the fields and runs down to the river, where an old wooden bridge crosses between beds of reeds. "
            "On the far side a cart lies across the road with its shafts in the air. Three men lean on it as if they had all day.\n\n"
            "“Bridge is closed,” one of them calls. “Go home. Tell them the bell is not coming back.”"
        ),
        "notes": (
            "Sella paid Captain Rusk Fenn’s band to let nobody cross for three days. They have not been told why, and they do not like the lights in the marsh.\n\n"
            "The fight: three Bandits stand in the open. Hidden: a Bandit behind the log, two Scouts on the high ground, and the captain at the campfire. "
            "Show the Scouts when they first shoot, the Bandit when somebody is on the bridge, and the captain at the start of round 2. "
            "The river is Difficult Terrain, and the slope to the Scouts is steep: the way up is round the north side.\n\n"
            "The bandits run or give up once the captain is down. He gives up below 15 Hit Points and tells what he knows: a woman paid him, with a silver bell-rope ring as proof.\n\n"
            "A Short Rest fits here. The party can also make camp on this side and take a Long Rest."
        ),
        "entry": [{"x": 4, "y": 8}, {"x": 4, "y": 9}, {"x": 3, "y": 8}, {"x": 3, "y": 9}, {"x": 2, "y": 8}, {"x": 1, "y": 9}],
        "objectives": [
            goal("Cross the Reed Bridge"),
            goal("Learn who paid the bandits", secret=True),
        ],
        "challenges": [
            check("See the archers on the hill", 14, "Success: the character sees one Scout. Show its token.", skill="perception"),
            check("Talk the bandits into leaving", 15, "Success with coin or a good threat: the two at the cart walk away, and the captain comes to see why.", skill="intimidation"),
            check("Swept off the bridge", 12, "For a creature pushed into the river. Failure: it is carried 10 feet south and is Prone.", ability="str", save=True),
        ],
    },
    {
        "name": "The Drowned Chapel",
        "map": 2,
        "readAloud": (
            "The marsh has taken most of the chapel. Its roof is gone, black water stands in the yard, and dead trees lean over the walls. "
            "But somebody has lit the two lamps by the door.\n\n"
            "Behind the door you hear a slow scraping, like a broom on stone, that stops when you do."
        ),
        "notes": (
            "This map has fog of war. Only the yard is uncovered. In the top-down view, open the Fog of War panel and uncover the nave when the big door opens, "
            "then the sacristy (east) and the vestry (west) when their doors do.\n\n"
            "The fight: three Skeletons stand in the nave. A fourth is in the sacristy, hidden so that nothing names it before its door opens. Two Shadows wait hidden behind the statues; show each when it attacks or is found. "
            "The sunken floor is Difficult Terrain.\n\n"
            "The vestry door is locked. Inside, the last abbot’s journal says how the bell came to be made: “Its voice is his own grave-bell. While it sounds, he sleeps.” "
            "In the sacristy crates: two Potions of Healing.\n\n"
            "The stairs behind the altar lead down to the vault. If the party is worn out, the vestry has one good door: a Long Rest is possible there. "
            "Sella and the abbot can wait."
        ),
        "entry": [{"x": 11, "y": 1}, {"x": 12, "y": 1}, {"x": 11, "y": 0}, {"x": 12, "y": 0}, {"x": 10, "y": 1}, {"x": 13, "y": 0}],
        "objectives": [
            goal("Find the way under the chapel"),
            goal("Read the last abbot’s journal in the vestry", secret=True),
        ],
        "challenges": [
            check("Notice the Shadows", 14, "Success: the shadows of the statues point the wrong way. Show both Shadows.", skill="perception"),
            check("Open the locked vestry", 13, "Success: unlock the door. A Strength check of DC 15 breaks it down and wakes everything in the nave.", skill="sleightOfHand"),
            check("Understand the journal", 12, "Success: ringing the clapper beside the abbot takes away his Multiattack until the end of his next turn, once.", skill="religion"),
        ],
    },
    {
        "name": "The Bell Vault",
        "map": 3,
        "readAloud": (
            "The stairs end in a cave where the water gives its own light, green and slow. In the middle of the water is an island of cut stone, and on it stands a tall shape "
            "in the rags of an abbot’s robe. A woman kneels beside him with a bronze clapper in her arms.\n\n"
            "“He is so nearly here,” she says, without turning round. “Please. Just a little longer.”\n\n"
            "The abbot lifts his head. “The living,” he says, “may join him.”"
        ),
        "notes": (
            "The fight: the Drowned Abbot (a Wight), Sella Marl (a Cultist Fanatic), and two Zombies on the causeway. A third Zombie is hidden under the east ledge; show it at the start of round 3.\n\n"
            "Two causeways reach the island, from the west and from the north-east. The water is Difficult Terrain.\n\n"
            "Sella: once the abbot has lost half his Hit Points, a character can use an action to reach her (see the challenges). On a success she lets go of the clapper and stops fighting. "
            "With the clapper in hand and the journal read, a character can ring it beside the abbot as an action.\n\n"
            "Ending: the abbot falls, and the water goes dark. The clapper is back in the bell by nightfall. What happens to Sella is for the party to say; the reeve asks for mercy.\n\n"
            "Reward: 50 GP each, the thanks of the village, and level 4."
        ),
        "entry": [{"x": 2, "y": 9}, {"x": 2, "y": 8}, {"x": 3, "y": 9}, {"x": 3, "y": 8}, {"x": 1, "y": 8}, {"x": 2, "y": 10}],
        "objectives": [
            goal("Take back the bell’s clapper"),
            goal("Lay the abbot to rest"),
            goal("Bring Sella home alive", secret=True),
        ],
        "challenges": [
            check("Reach Sella", 15, "Success: she lets go of the clapper and stops fighting. Advantage for whoever speaks of her son with kindness.", skill="persuasion"),
            check("The cold of the vault", 11, "For a creature that ends its turn in the water. Failure: its Speed is 10 feet less until the end of its next turn.", ability="con", save=True),
        ],
    },
]


def main():
    adventure = {
        "format": "cozyvtt-adventure",
        "version": 1,
        "name": "The Quiet Bell",
        "description": (
            "Three nights ago the bell of Osier Ford fell silent, and now the drowned are walking up out of the river. "
            "Four scenes for four characters of level 3: a village at dusk, a bridge held against them, a flooded chapel, and what lies under it. One or two evenings of play."
        ),
        "maps": [board.file() for board in BOARDS],
        "scenes": SCENES,
        "characters": json.loads((HERE / "sample-adventure-characters.json").read_text(encoding="utf-8")),
    }
    OUT.write_text(json.dumps(adventure, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{OUT}: {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
