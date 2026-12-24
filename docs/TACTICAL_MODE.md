# Tactical mode

A plan for a tactics game run by a game master, with the look of classic
tactical RPGs and the rules of Dungeons & Dragons, fifth edition, as revised
in 2024 ("5.5e"). First the board: a diamond grid with tile elevation, a
rotating camera, and movement that respects height. Then the game on it:
characters built by the rules, actions and spells, monsters, prepared
adventures, and combat the VTT resolves.

This page is the roadmap. Each phase below is one pull request, and a phase
starts only after the one before it has merged. Sections are updated as phases
land.

## What the genre does

This is a study of the conventions shared by isometric tactical RPGs, taken
from how those games play and from public design write-ups. No game binaries,
data files, art, names or maps were examined or copied, and none will be: the
tactical mode is an original implementation of genre mechanics on this VTT's
own data.

| Convention | How it works in the genre | What it means here |
| --- | --- | --- |
| Diamond grid | A square grid drawn in 2:1 dimetric projection, so each cell is a diamond twice as wide as it is tall. | A second way to draw the existing square grid. The cell model does not change. |
| Tile height | Each cell has an integer height. Cliffs, stairs and rooftops are stacks of steps. | One small integer per cell, stored on the map. |
| Camera | Four fixed views, a quarter turn apart, so nothing stays hidden behind a wall. | A per-viewer rotation of 0, 90, 180 or 270 degrees. |
| Move and Jump | A unit walks up to *Move* cells, orthogonally, and can climb or drop at most *Jump* height steps between neighbouring cells. Allies can be passed through, enemies cannot, and nobody ends on an occupied cell. | A flood fill over the height grid, drawn as highlighted cells. |
| Attack range | A minimum and maximum distance in cells, plus a vertical tolerance. Height can extend ranged reach. | A range template that also reads the height grid. |
| Facing | Units face one of four directions. Attacks from the side or the back are stronger, so every turn ends by choosing a facing. | Not used: the chosen rules have no facing. A token's `rotation` stays cosmetic. |
| Turn timeline | Each unit gains charge every tick according to its speed and acts at a threshold, so fast units act more often. The upcoming order is shown as a list. | Not used: turns follow the rules' initiative order, which the tracker already keeps. |
| Turn flow | Move, act, then wait and face, in either order for the first two. | An action bar for the token whose turn it is, with what the rules give a turn: movement, an action, a bonus action and a reaction. |

## What the VTT has today

- The map is three stacked 2D canvases drawn by pure layer functions
  (`frontend/src/components/campaign/map/layers/`). There is no rendering
  library and no WebGL.
- The grid is square. Token positions are whole cells with a bottom-left
  origin, and all conversion goes through `map/coords.ts`.
- Tokens are a JSON array on `Map.tokens`. A token already has a `rotation` of
  0 to 360 degrees.
- Initiative is an in-memory order per campaign, sorted by a single number.
- Nothing stores height, and nothing checks distance or turn ownership when a
  token moves.
- Fog, walls, dynamic lighting and vision are computed in top-down pixel space.

## Design decisions

1. **The isometric view is another projection of the same map.** Cells,
   tokens, permissions and socket events stay as they are. A map that has no
   height data is a flat board and still works in either view.
2. **Canvas 2D stays.** Tiles are drawn back to front with the painter's
   algorithm. A battle map is at most a few thousand cells, which a dirty-flag
   canvas handles without a new dependency.
3. **The map picture is draped over the tile tops.** Each cell's square of the
   existing map image is drawn onto its diamond, so every current map is usable
   at once. Tile sides are shaded faces.
4. **Height is DM data on the map.** One integer from 0 to 32 per cell, in a
   new `Map.tileHeights` column, edited with a DM brush tool.
5. **The VTT resolves the game, by the D&D rules.** The goal is a tactics
   game run by a game master: the GM prepares the adventure's maps, monsters,
   non-player characters and challenges, players build characters by the
   rules, and in combat the VTT works out who can act, what an action
   reaches, the rolls, the damage and the conditions, and applies them. The
   GM can always overrule a result. The rules are D&D's 2024 revision, on
   top of the D&D 5e system the VTT already has (sheets, attacks, spells,
   conditions, the creature library). Insulam's own rules are not
   implemented; [INSULAM_INTEGRATION.md](INSULAM_INTEGRATION.md) is
   unaffected.
6. **Movement limits are advisory until the VTT runs the turn.** Reach is
   highlighted for everyone, and a token can still be put down outside it.
   Refusing a move belongs with combat resolution (phase 14), where the
   server knows whose turn it is; the reach module moves to shared code then.
   The DM is never limited.
7. **Hidden things stay hidden.** The tactical view hides from a player
   what the top-down view does, by the same rule and from the same data, so
   everyone may use either view on every map. A square is unknown,
   remembered or seen; the height, ground, scenery, creatures and spell
   areas of an unknown one are taken out before anything is drawn, picked or
   measured, rather than painted over. The DM sees everything, or what a
   player sees when previewing.
8. **Shared maths is shared code.** Reach and timeline rules live in
   `utils/rules/` in both projects, byte-identical, under the existing parity
   test.

## Phases

### The board

| # | Phase | What ships | Main files |
| --- | --- | --- | --- |
| 0 | Plan | This page. | `docs/TACTICAL_MODE.md` |
| 1 | Geometry core | Pure, tested modules: the height grid type, cell-to-screen projection with height and camera rotation, draw order, and screen-to-cell picking. No visible change. | `frontend/src/components/campaign/map/iso/` |
| 2 | Height data | The `Map.tileHeights` column and migration, validation, a DM route and a socket event to set heights, and the API and event documentation. | `backend/prisma/`, `backend/src/routes/maps.ts`, `backend/src/validators/`, `backend/docs/` |
| 3 | Isometric view | A view switch and camera rotation on the map. Terrain as raised tiles with the map picture on top, grid, and tokens as upright markers. Picking, so tokens can be moved in this view. | `MapView.tsx`, `TacticalMapCanvas.tsx`, `map/iso/` |
| 4 | Height brush | A DM tool to raise, lower, flatten and fill cells, with undo. | `map/tools/` |
| 5 | Movement reach | Move and Jump values on a token, the reach flood fill, highlighted cells and a path preview while a token is carried. | `map/iso/reach.ts`, `map/iso/tacticalStats.ts` |
| 6 | Movement by the rules | Speed read from the character sheet or stat block and turned into squares, eight-way movement with the map's diagonal rule, slopes, climbs and drops by height. The reach and its cost in feet. | `map/iso/reach.ts`, `map/iso/tacticalStats.ts` |
| 7 | The turn | What a creature has spent this turn, kept by the server beside the initiative order: movement, action, bonus action and reaction. An action bar in the tactical view, with Dash, Disengage and the other standard actions that change movement. | `initiativeState.ts`, `InitiativeTracker.tsx`, `TacticalMapCanvas.tsx` |
| 8 | Distance, sight and cover | The distance between two creatures in feet, whether one can see the other over raised ground, and the cover the ground and other creatures give, shown while a token is carried over a target. Weapon ranges and areas of effect come with actions as data (phase 10) and combat resolution (phase 14). | `map/iso/sight.ts`, `TacticalMapCanvas.tsx` |

### The game on the board

| # | Phase | What ships |
| --- | --- | --- |
| 9 | Rules engine | On the server: d20 tests with advantage and disadvantage, attack rolls against Armor Class, saving throws against a DC, damage by type with resistance, vulnerability and immunity, critical hits, temporary hit points, the conditions with their durations, concentration, and death saving throws. |
| 10 | Actions as data | What a creature can do, in a form the engine can run: weapon attacks from the sheet, spells, and monster actions, each with its cost in the turn, range, area, targets and effects. An editor for the GM's own. |
| 11 | Characters by the rules | Guided character creation and levelling that fills in the existing D&D 5e sheet: species, background, class and level choices. Gestalt by default, with house rules a campaign switches on (see below). |
| 12 | Monsters | Stat blocks from the 2024 rules' reference document, ready to act in combat. The creature library imports the 2014 one today. |
| 13 | Adventures | An adventure as an ordered set of prepared maps and encounters, with objectives and challenges, that the GM runs scene by scene. |
| 14 | Combat resolution | On a creature's turn: choose an action, see valid targets and the area, confirm, and the server rolls, applies damage and conditions and writes the result to the log. The GM can adjust or undo. Fog and dynamic lighting in the tactical view. |

### The look: standing figures and built scenes

The tactical view becomes a scene: painted characters standing upright on a
raised board, always turned to the viewer, among scenery the GM builds. The
technique (flat figures in a scene with depth) is common to many games. The
art here is this project's own: smooth, illustrated shapes with soft shading
and a clean outline, not pixel art, and nothing taken from or made to
resemble a particular game.

| # | Phase | What ships |
| --- | --- | --- |
| 15 | Standing figures | A token in the tactical view stands as a full figure with its feet on the tile, a shadow under it, a name, a hit point bar and condition marks. It faces one of four ways, seen from the front or the back and mirrored for the other two, turns as it walks and steps from square to square. Facing is only for looks. A token without a figure keeps its round marker, now on a stand. |
| 16 | Your own picture | Any player uploads a picture for their own token: a full figure with a clear background, front and, if they have one, back, placed on the tile with a size and foot position they can adjust. |
| 17 | Character maker | A figure built from parts drawn by this project: body, species features, face, hair, clothes, armour, weapon, shield and colours, with a live preview in all four directions. It suggests a start from the character's species, class and equipment. Saved as the choices, not as a picture, so it can be changed later. |
| 18 | Scene maker | The GM paints ground (grass, dirt, stone, sand, water, snow, wood) onto cells and places scenery (trees, rocks, houses, walls, fences, furniture, lamps), which stand on the board, turn with the camera and fade when a figure is behind them. A map can start blank, with no picture. Scenery can block squares, as raised ground does. |
| 19 | Monsters as figures | Drawn figures for the kinds of creature in the reference document, chosen by type and size, so a fight has no plain discs. |
| 20 | Life in the scene | Short motions for attacking, casting, being hit and falling, and effects for spells and damage numbers. Reduced-motion settings are obeyed. |
| 21 | Light and fog in the scene | Fog, vision and light sources drawn in the tactical view, so players can use it on every map (the rest of design decision 7). |
| 22 | Ready to play | A sample campaign made with these tools, a full fight played in a browser by a GM and players on a computer and a phone, and the faults it shows fixed. |

### How the work runs

The work goes round one loop until the list under "Finished means" holds.

1. **Plan.** Read the status table and the faults found, and choose the next
   slices. Slices built at the same time must not depend on each other.
2. **Build.** One branch for each slice, with tests and documentation.
3. **Test.** Type checks, lint and tests, then the real application in a
   browser. What the browser shows wrong goes back into the plan.
4. **Ship.** One pull request for each slice, merged when every CI job
   passes. An instance is updated from `main`, as
   [DEPLOYMENT.md](DEPLOYMENT.md) describes, when its owner decides.
5. **Record.** Update the status table, then start again.

**Finished means** that, in a browser and without help from the table:

- a player creates a character with the guided builder and makes or uploads
  its figure;
- a GM builds a scene from blank, with ground, height and scenery, and puts
  monsters in it;
- a whole fight is played in the tactical view, on a computer and on a phone,
  with every class feature and spell the reference document gives either
  resolved by the server or listed in the DM guide as left to the table;
- everyone at the table sees the same scene, with hidden things hidden.

### The rules and what may be shipped

Wizards of the Coast publishes the core of the 2024 rules as the System
Reference Document 5.2, under the Creative Commons Attribution 4.0 licence.
That document is the only source of rules content for this project: the
rules of play, and the species, backgrounds, classes, spells, equipment and
monsters it contains, credited as [SRD_ATTRIBUTION.md](../SRD_ATTRIBUTION.md)
does for the 2014 document today. Anything printed only in the rulebooks
themselves (most subclasses and backgrounds, many spells and monsters) is not
in it and is not shipped. A GM can still enter such things by hand for their
own table, as with any homebrew.

### Character creation: gestalt and house rules

Characters are built gestalt by default: at each level a character advances
in two classes at once and has the features of both. The fifth edition has no
official gestalt rule, so the VTT fixes one, and a campaign can turn gestalt
off for ordinary single-class characters.

- **Hit points** use the larger of the two classes' Hit Dice, once.
- **Proficiencies** are those of both classes; saving throws are the two each
  class gives at level 1.
- **Nothing doubles** that both classes give at the same level: one Ability
  Score Improvement or feat per level, and Extra Attack does not stack.
- **Spell slots** follow the multiclass table for the sum of both classes'
  caster levels, never above the character's level.
- **Multiclassing** within either track stays as the rules have it.

An existing character gains one level at a time the same way
(`rules/dnd/levelUp.ts`, `POST /api/characters/{id}/level-up`): in gestalt a
level in each track. The builder and a level go through one function
(`characterState.ts`), so a character raised step by step ends up as the one
built at that level; `levelUpProperty.test.ts` holds that for the twelve
classes and several pairs, level by level. A level is worked out twice, at
the old level and the new, and only the difference is merged into the stored
sheet (`mergeSheet.ts`), which is what keeps hand edits. The sheet's `build`
record says what was chosen; a sheet without one is read as far as it goes
(`readSheet.ts`) and the player is asked for the rest. In a running fight
only the DM can give a level.

On top of that a campaign has house rules, each a switch in the campaign's
settings that character creation obeys. They are on by default, and a
campaign that wants the rules as written turns them off.

- **Ability scores go to 22**, not 20.
- **Every fourth level gives both a feat and +2 to ability scores** (+2 to
  one score or +1 to two), at character levels 4, 8, 12, 16 and 20, in place
  of the choice between the two. A feat's own +1 to a score still applies.
  The extra improvements some classes get at other levels give the same
  pair. Gestalt does not double it: one such gain per level.
- **Background ability scores are unlinked.** The increases a background
  gives go to any scores the player chooses.
- **The background's feat is free.** A character takes any origin feat,
  whatever the background.

### Where the rules meet the board

The rules measure in feet and say little about height on a grid, so the VTT
fixes these conventions. Each is a default the GM can see and, where it
matters, change per map.

- **Squares.** A square is the map's own scale, 5 feet unless the map says
  otherwise. Speed in feet becomes squares at that scale.
- **Diagonals.** A token moves in eight directions, and a diagonal costs
  what the map's diagonal setting says: always one square, or alternately
  one and two.
- **Height.** One height step is half a square (2.5 feet at the usual
  scale). A rise or drop of one step between neighbouring squares is a slope
  or a stair and costs nothing extra. A larger one is a climb: each extra
  foot costs a foot more, as the rules say of climbing.
- **Cliffs.** A map may set a cliff height (the **Cliff** list beside the
  height brush, off by default). A rise that tall or taller between
  neighbouring squares is a wall: nobody walks up it. A drop that tall can
  still be jumped, and is a fall. Stored with the tile heights as `cliff`, in
  height steps.
- **Falls.** A drop of 10 feet or more can be jumped instead of climbed; the
  view warns of the fall and its damage.
- **Obstacles.** The GM paints squares impassable with the **impassable**
  brush (trees, boulders, pillars, anything drawn on the map that nobody can
  stand in), stored with the tile heights as `blocked`. Nobody enters or
  passes through one, and a player cannot drop a token on one. An object
  token (type `object`) blocks every creature, whichever side, where a
  creature blocks only the other side. The GM may still put a token anywhere.
  The top-down view does not enforce any of this. Where the scenery counts in
  the rules, the reach also goes round drawn walls and shut doors and pays for
  undergrowth and furniture, as a hint.
- **Distance.** Between two creatures: the squares between their nearest
  edges, counted by the map's diagonal setting, or the difference in the
  height of the ground they stand on if that is the greater.
- **Areas.** A Sphere, Cylinder, Cube or Emanation covers the squares within
  its size by the map's own distance (its diagonal rule), so a Sphere is a
  square on a map with flat diagonals and nearer a circle with alternating
  ones; the aim, the area left on the map and the server count the same
  squares (`frontend/src/utils/areaSquares.ts`, `spellZones.ts`). A square is
  in a Cone or Line when its centre is. A Sphere or Cylinder is centred on
  the middle square of the creature aimed at. A Cone or Line starts at the middle of
  the caster and points at the creature aimed at; a Cone is as wide as it is
  long, a Line one square wide, and neither covers the caster's own squares.
  A Cube is placed around the creature aimed at (one an even number of
  squares wide reaches one square further left and up), or laid against the
  caster when the spell's Cube starts there (Thunderwave). An Emanation reaches its
  size from the caster's edges. Heights are not counted. Where the scenery
  counts in the rules, a creature with total cover from the point the area
  starts at is left out of it (`backend/src/utils/clearPath.ts`).
- **Sight and cover.** A creature stands two height steps tall for each
  square of its size. Lines run from the top of the attacker to four heights
  on the target. Ground that rises above a line blocks it. None blocked is no
  cover, one or two is half cover, three is three-quarters cover, and four is
  total cover: the target cannot be seen. Another creature in the way gives
  at least half cover, as the rules say. Where the map's scenery counts in the
  rules (`scene.rules`), each piece is a box as tall as its kind
  (`utils/sceneRules.ts`): one that could give up to three-quarters cover is
  measured on the same four lines, and one that can hide a target whole, like a
  drawn wall or a shut door, by the target's four corners from the attacker's
  best corner. The highest of all these counts, and names what gave it.
- **Turn order.** Initiative, as the tracker keeps it. No facing.

## Status

| Phase | State |
| --- | --- |
| 0 Plan | Done |
| 1 Geometry core | Done: `map/iso/heightGrid.ts`, `map/iso/projection.ts` |
| 2 Height data | Done: `Map.tileHeights`, `GET` and `PUT /maps/:id/heights`, the `heights:replaced` event, carried through resize, export and import |
| 3 Isometric view | Done: `MapView.tsx` switches between `MapCanvas` and `TacticalMapCanvas.tsx`, drawn by `map/iso/drawIsoScene.ts`. The token menu (`TokenMenu.tsx`, `map/useTokenMenu.ts`) is shared by both views. Fog and lighting came with phase 21 |
| 4 Height brush | Done: raise, lower and level brushes with undo in `TacticalMapCanvas.tsx`, from `map/iso/heightBrush.ts` and `map/iso/useHeightBrush.ts` |
| 5 Movement reach | Done, then reworked by phase 6: the reach flood fill, highlighted cells and path preview |
| 6 Movement by the rules | Done: speed from the stat block or set on the token, eight-way movement with the map's diagonal rule, slopes, climbs and falls, in `map/iso/reach.ts`. Replaces phase 5's Move and Jump. Player character speed is set by hand until the server reads sheets |
| 7 The turn | Done: `turn` and `reactionsSpent` in the combat state, the `turn.update` and `turn.end` events, and `TurnBar.tsx` under the map. Movement is counted for moves in the tactical view. Counts are kept, not enforced |
| 8 Distance, sight and cover | Done: `map/iso/sight.ts`, shown as a line and a hint while a token is carried over another. Scenery and drawn walls count where the map says so (`utils/sceneRules.ts`, `boardSight.ts`), and the hint names what gives the cover |
| 9 Rules engine | Done as a library: `backend/src/rules/dnd/` (D20 Tests, attacks and cover, saves, damage and healing, conditions, death saves). Phase 14 puts it behind combat, starting with the attack roll resolution. The text of the rules themselves ("Playing the Game" and the "Rules Glossary" of the SRD 5.2.1) is in `data/srd-5.2.1-rules.json` (built by `scripts/srd-rules.py`, read by `rulesText.ts`), served by `GET /api/campaigns/{campaignId}/rules/dnd/reference` and looked up in the **Rules of play** panel (`components/campaign/RulesReference.tsx`). Of the standard actions the VTT applies Attack, Magic, Dash and Dodge (`dodging` in the combat state, read by `conditions.ts` into attack rolls and Dexterity saving throws). Opportunity Attacks are offered when the acting combatant moves out of an enemy's reach (`opportunity.ts`, `opportunities` in the combat state, `combat.attack` with `opportunity: true`), and Disengage stops them. Ability checks are rolled by the server against a DC (`checks.ts`, `combat.check`, the **Check** panel of the turn bar), which is how the Hide action is taken and how Search, Study and Influence are rolled; `combat.actions` gives a creature's passive Perception. On a lit map an attack and an Opportunity Attack ask whether each side can see the other (`creatureSees` in `utils/spirit-layer.ts`, on the shared `visibilityRule.ts`): darkness gives Disadvantage or Advantage. The 38 weapons of the reference document are in `utils/srdWeapons.ts` (the same file on both sides, written by `scripts/srd-weapons.py`): the sheet editor adds one as an attack, a sheet attack named after one takes its properties, and a Heavy weapon gives Disadvantage under 13. Of the masteries, Topple, Push and Graze are applied for an attack the sheet marks `useMastery` when its character has Weapon Mastery (`masteries.ts`); Sap, Slow and Vex are kept in the combat state as `marks` until used or run out; Cleave and the Light extra attack with Nick are `combat.attack`'s `extra` (`rules/dnd/extraAttacks.ts`), counted once a turn against `turnSerial`. Every creature has the Unarmed Strike among its actions (`unarmed.ts`): damage, Grapple, and Shove to knock Prone or push. Rests are resolved for a character's sheet (`rests.ts`, `combat.rest`, the roster's character menu): a Short Rest spends a Hit Point Die and heals, a Long Rest restores Hit Points, Hit Point Dice and spell slots and eases Exhaustion. Still to do from that text: Help and Ready (recorded by name only), features that come back on a rest, ending a grapple when the grappler is Incapacitated or moved away, knocking a creature out, ending Invisible when a hidden creature is found or attacks, Heroic Inspiration, jumping (Difficult Terrain is painted by the DM and stored with the tile heights as `difficult`, and costs a foot more for each foot in `reach.ts`; a fall's damage and Prone are applied: `falling.ts`, `combat.fall`, sent by the tactical view when a move drops 10 feet or more; a Prone creature crawls and stands up for half its Speed with `combat.stand`, and conditions that leave a Speed of 0 stop movement), ability checks, grappling and shoving, and rests |
| 10 Actions as data | Done: `backend/src/rules/dnd/actions.ts` reads a sheet's attacks and a stat block's actions (attack rolls, saving throws, damage, defences) in the 2014 and 2024 wording. `spells.ts` holds the 339 spells of the SRD 5.2.1 (`data/srd-5.2.1-spells.json`, built by `scripts/srd-spells.py`) and reads each one's attack, saving throw, damage, area and scaling; a sheet's cantrips and prepared spells are listed among its combat actions, and every one of them can be cast; `data/spell-coverage.json` says what the server resolves of each and what the table does |
| 11 Characters by the rules | Done for the reference document: the campaign's switches (`Campaign.characterRules`, `utils/characterRules.ts`, the Characters tab of Campaign Settings) and the numbers a build needs in `backend/src/rules/dnd/advancement.ts` (Hit Dice and hit points, saving throws, feats and ability score points by level, spell slots, for one class or two). The backgrounds, species and feats of the reference document are in `data/srd-5.2.1-origins.json` (built by `scripts/srd-origins.py`), read by `origins.ts`, which also decides what the house rules change about an origin. The twelve classes are in `data/srd-5.2.1-classes.json` (built by `scripts/srd-classes.py`), read by `classes.ts`: core traits, the columns of each features table, features by level, Metamagic and Eldritch Invocation options and one subclass each; a test holds `advancement.ts` to the document's own tables. `buildCharacter.ts` checks a character's choices against the campaign's rules and works out the D&D 5e sheet they make, and `routes/rules.ts` serves the catalogue (`GET /api/campaigns/{campaignId}/rules/dnd`) and the builder (`POST …/rules/dnd/build`) to a campaign set to D&D 5e. The builder writes the starting equipment chosen into the inventory, the armor worn into the Armor Class and the weapons into attacks (`startingEquipment.ts`), and checks and writes each casting class's cantrips, prepared spells, a Wizard's spellbook, a Land Druid's land spells and a Warlock's Mystic Arcanum (`spellChoices.ts`), and the spells of Magic Initiate and the species with their own ability and casts without a slot (`grantedSpells.ts`). It does not work out the numbers a species trait or a feature changes. The New Character dialog offers it as **Build by the campaign's rules** (`components/character/dnd/`). `buildQuestions.ts` works out every choice still open for the form (`POST …/rules/dnd/build/questions`), and `levelUp.ts` the choices and changes of a character's next level (`routes/characterLevels.ts`). Content beyond the reference document is not shipped |
| 12 Monsters of the reference document | Done: the 330 stat blocks of the SRD 5.2.1 are in `backend/src/rules/dnd/data/srd-5.2.1-monsters.json` (built by `scripts/srd-monsters.py`, read by `monsters.ts`), and the creature library is filled from them (`services/creatureSeed.ts`) in place of the 2014 creatures it used to fetch |
| 13 Adventures | Done: `Adventure` keeps its scenes as JSON over the campaign's own maps, whose tokens are the monsters (`services/adventures.ts`, `routes/adventures.ts`, `validators/adventures.ts`). Going to a scene changes the table's map and places the party (`adventures/partyPlacement.ts`); players are sent only what `tableView` builds. `adventures/adventureFile.ts` writes and reads the file an adventure travels in, and `adventures/archive.ts` puts adventures in a campaign archive. The DM's panel is `frontend/src/components/campaign/adventure/`. A challenge is asked with `combat.check` (`ask`, `save`). Not built: an entry square for each character, and fog that opens by itself with a door |
| 14 Combat resolution | Done: attack rolls, saving throws, spells and features. `backend/src/rules/dnd/resolveAttack.ts` and `resolveSave.ts` decide them, and `websocket/handlers/combat.ts` (`combat.actions`, `combat.attack`, `combat.save`) applies the damage and logs the roll; `AttackMenu.tsx` asks for them in the tactical view. Distance and cover are in `utils/boardSight.ts`, the same file on both sides. Casting a levelled spell spends a spell slot of the level chosen. An effect with an area is aimed at a creature, or at an empty square (`combat.save` with `point`, checked against its range): `utils/boardArea.ts` finds the squares it covers and the menu sends everyone standing in them. `featureEffects.ts` reads from a sheet's features how many attacks the Attack action makes (Extra Attack) and which features cost a Bonus Action or a Reaction; the turn counts attacks and offers those features. Death saving throws are rolled by `combat.deathSave` and marked by damage at 0 Hit Points. Class features with uses are counted on the sheet (`resources.ts`, `featureUses`): Second Wind heals and Action Surge gives the action back through `combat.feature`, and rests give the uses back. Rage is applied as a `rage` mark (resistance, Rage Damage, Strength Advantage, no spells). Sneak Attack adds the Rogue's dice once on each turn (`rules/dnd/sneakAttack.ts`). Bardic Inspiration, Channel Divinity, Wild Shape, Focus Points, Sorcery Points and Favored Enemy are counted and given back on rests (`rules/dnd/resources.ts`). Cunning Action and a Monk's Focus change the turn as Bonus Actions (`rules/dnd/bonusActions.ts`). Lay on Hands heals from the Paladin's pool, or ends Poisoned, through the server. The Help action (`combat.help`) leaves a `help` mark for an ally's next attack; the Ready action (`combat.ready`) a `ready` mark, released by `combat.attack` with `readied: true`. Healing spells (`combat.heal`) roll and apply their healing. Concentration is a `concentration` mark, saved for on damage (`combat.concentrate` starts or ends one by hand). A stat block's Legendary Actions are counted per round (`legendary` marks). A stat block's Multiattack is read into its attacks (`rules/dnd/multiattack.ts`) and made from the attack menu in one go. A stat block's "(Recharge 5–6)" action is spent when used and rolled for at the start of its creature's turn (a `recharge` mark). Conditions a stat block's hit or failed save gives (`rules/dnd/actionConditions.ts`) are put on the target, and those tied to a creature's next turn come off when it starts or ends; a repeated save is rolled at the end of the target's turn (`websocket/turnHooks.ts`). Armor Class from equipped armor, Shield, Unarmored Defense and Defense (`utils/srdArmor.ts`, both sides). Feats (`rules/dnd/feats.ts`): Savage Attacker, Archery, Great Weapon Fighting in attacks; Alert and Dwarven Toughness at creation. Species traits (`rules/dnd/species.ts`): Darkvision on a character's new token, species resistances, Halfling Luck, Orc Relentless Endurance. The DM can undo the last resolved combat actions (`websocket/combatUndo.ts`). What the server resolves of each of the 319 class, species and feat features is in `data/feature-coverage.json`, held to the code by `coverage.test.ts`, and the DM guide lists what is left to the table. Fog and lighting in the tactical view came with phase 21 |
| 15 Standing figures | Done: a token's `figure` and `facing` (`frontend/src/figures/types.ts`, the same file in `backend/src/figures`), carried by tokens, token templates and creatures. `map/iso/drawFigures.ts` draws and picks the standing tokens, with names, hit point bars and condition marks; `map/iso/figureRaster.ts` keeps made figures as pictures; `map/iso/figureWalk.ts` walks a moved token from square to square, for everyone who sees the move. |
| 16 Your own picture | Done: a character holds its figure (`Character.figure`), as it holds its token picture. Changing it repaints the tokens bound to the character, a new token starts with it, and a player sets it only there; the DM may give one token another. `components/figures/FigureDialog.tsx` opens from the roster, the sheet, the token editor, the creature form and the token template form. `figures/pictureTools.ts` trims, finds the feet and clears a plain background in the browser; `figures/figurePicture.ts` reads and writes the files. Clearing works from the borders inwards, so a gap closed in by the figure stays |
| 17 Character maker | Done: figures are drawn by code from a recipe of parts and colours (`frontend/src/figures/`: `drawFigure.ts`, the choices in `catalogue.ts`), front and back; `suggestRecipe.ts` makes a starting figure from a D&D 5e sheet's species, classes and equipped items, and `figureThumbnail.ts` keeps small pictures. The maker is `components/figures/FigureMaker.tsx`. It is the second way of the figure dialog (phase 16) and the last step of the guided character builder. A D&D 5e character made from a filled-in sheet is stored with the suggested figure, so skipping that step keeps it. A figure does not change by itself when the sheet's equipment does |
| 18 Scene maker | Done: `Map.scene` (ground per square and up to 1000 pieces of scenery), `GET` and `PUT /maps/:id/scene`, the `scene:replaced` event, carried through resize, export and import; ten grounds and 34 kinds of scenery drawn by code (`iso/groundArt.ts`, `iso/propArt.ts`), sorted with figures and tall tiles and kept as pictures between frames; the **Build** panel with undo and redo, also by touch; maps created blank or from six ready scenes, and shown from above in the top-down view. Scenery that blocks marks its squares in `tileHeights.blocked`. Scenery counts in the rules by a switch on the scene (`sceneRules.ts`, shared by both sides; tested on random maps by `sceneRulesAgree.test.ts` in each): cover, sight, difficult terrain. Walls and doors are drawn in the panel (`sceneWalls.ts`), a house's inside can be a room (`sceneEdits.ts`), areas are copied and kept as stamps (`sceneStamp.ts`, `SceneStamp`), and trees, rocks and grass scattered (`sceneScatter.ts`). Left out: water does not move, and bridges and stairs do not lift a figure |
| 19 Monsters as figures | Done: every stat block of the reference document has a figure of its own. `frontend/src/figures/creatures/` draws 21 body plans that take parts, sizes and colours, each in a box of its own (`figureBoxOf` in `drawFigure.ts`); `monsterTable.ts` has a line for each of the 330 creatures; `suggestMonster.ts` finds the line by a creature's name, else by a word of it, else by its type; `standIn.ts` draws an NPC token with no figure or picture as that. Nothing is stored, and a player's screen works from the name it was sent and nothing else. A token given `ROUND_MARKER` as its figure keeps its round marker. The DM can store one of the drawings as a token's own figure (`components/figures/FigureCreatureTab.tsx`, from Edit Token, the Creature Library and the token templates): players are sent it as any figure, without the name it has in the table, and never for a token whose identity is obscured (`utils/tokenMask.ts`) |
| 20 Life in the scene | Done: `figures/motion.ts` gives each motion (breath, walk, strike, shoot, cast, hit, fall, lie, drop, prone) as a pose for a frame, which the drawing code of people and of the 21 body plans takes as joint angles; `iso/figureRaster.ts` keeps the frames, sized so that all fit in 60% of its 16 million pixels, and draws missing ones a few milliseconds at a time; `iso/picturePose.ts` moves uploaded pictures and round markers as a whole. The server sends what a roll looks like as `play` on `dice.rolled` (`websocket/combatPlay.ts`), cut to the tokens each member is sent. `iso/sceneMotion.ts` decides by the clock who does what and is a class without a canvas; `iso/drawMotion.ts` and `iso/effectArt.ts` paint it, only on squares the viewer sees. At rest the scene is drawn every 150 ms where water, fire or a spell area moves and every 300 ms for breath alone, never in a hidden tab, with motion reduced, or after a minute without the pointer or a key. At most two bright effects begin in a second. The top-down view shows the numbers and a ring (`map/useHitRemarks.ts`). Left out: a play for effects with no line in the dice log (Bless), whose conditions still show |
| 21 Light and fog in the scene | Done: `map/sightRule.ts` is the visibility rule both views ask; `map/iso/sightRaster.ts` samples it finer than a square, `sceneSight.ts` makes of it what a viewer knows, sees and how dark it is, and cuts heights, scenery and spell areas to that; `useMapSight.ts` keeps it up to date and is where the view gets its tokens, heights, scenery, walls and doors. `drawSight.ts` draws the darkness, the light and the glow of lamps, `drawMapWalls.ts` the walls and doors. A map with nothing hidden skips all of it. Lamps, torches, campfires and candles of the scenery light the map with a switch on the piece, worked out from the scene and never stored as lights. What manual fog hides, creatures and terrain, is not sent to players (`backend/src/utils/fogMask.ts`, `websocket/playerFog.ts`). To do: withholding heights and scenery on a map with dynamic lighting and no fog |
| 22 Ready to play | Done: *The Quiet Bell* (`backend/src/adventures/data/the-quiet-bell.json`, written by `scripts/sample-adventure.py`), four scenes for level 3 with four ready characters built by the guided builder's own code, added with one press and tested to import whole. It was played from the first scene to the last by a DM and two players, one on a phone, and the small faults met on the way were fixed |
| 23 A finished look | Done: `iso/wallLook.ts` finds rooms from the walls and decides what each wall is made of and how it stands (whole behind a room, cut before one, half as high in the open) for each of the four turns; `iso/drawMapWalls.ts` cuts walls into pieces by square, joins them with posts and lowers what would hide a creature or a door; `iso/wallArt.ts` draws them. The material is `WallSegment.material`, or `MapScene.wallMaterial` for the map. `iso/backdrop.ts` draws the surroundings on a canvas of their own, only when the camera or the kind changes: `MapScene.backdrop`, else the ground at the edge, else darkness while the viewer has squares unknown. `iso/fitBoard.ts` counts trees, walls and figures in "Fit the map". `iso/tokenBase.ts` lays a token's shadow on each square it covers. Measured in headless Chromium without a graphics card, 1400 by 900, 12 moving figures, median of a whole frame (with the discreet walls in brackets): tavern 17 ms (15); a 60 by 60 map with 400 walls and 300 pieces 36 ms fitted (33) and 46 to 49 ms near (33 to 40), the same at rest and in a fight; cutting 400 walls 4 to 6 ms and only when walls, sight or the camera's turn change; the backdrop 4 to 6 ms when the camera moves and nothing otherwise. Left out: Universal VTT files have no place for a material, so an exported map gets its walls' look from the ground again |
