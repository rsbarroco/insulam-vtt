# CozyVTT Dungeon Master Guide

So you're running the show. Welcome to the DM side of CozyVTT — where you get all the tools to build worlds, set the atmosphere, and guide your players through whatever story you have waiting for them.

This guide focuses on DM-specific features. For general platform features (character sheets, dice, chat, etc.), refer to the [User Guide](USER_GUIDE.md).

---

## Table of Contents

1. [Creating and Managing Campaigns](#creating-and-managing-campaigns)
2. [Preparing Your Maps](#preparing-your-maps)
3. [Setting Up Tokens](#setting-up-tokens)
4. [The Creature Library](#the-creature-library)
5. [Token Templates](#token-templates)
6. [Campaign Export & Import](#campaign-export--import)
7. [Managing Your Players](#managing-your-players)
8. [Running a Session](#running-a-session)
9. [Adventures](#adventures)
10. [Combat and Initiative](#combat-and-initiative)
11. [The Tactical View](#the-tactical-view)
12. [Fog of War](#fog-of-war)
13. [Walls & Dynamic Lighting](#walls--dynamic-lighting)
14. [The Spirit Layer](#the-spirit-layer)
15. [Atmosphere Controls](#atmosphere-controls)
16. [Session State and Continuity](#session-state-and-continuity)
17. [Tips and Best Practices](#tips-and-best-practices)

---

## Creating and Managing Campaigns

### Creating a Campaign

From the **Dashboard**, click **Create Campaign**. Fill in:

- **Campaign Name** — The title your players will see
- **Description** — A brief blurb about the campaign (optional but recommended)
- **Game System** — The ruleset you're playing under

Click **Create Campaign** and you're taken directly to the campaign page.

*Screenshot pending — Campaign creation modal.*

### Campaign Settings

Once inside the campaign, click the **Campaign Settings** button (gear icon in the header) to open the Campaign Settings panel. It has four tabs:

- **General** — the **Campaign Name** and **Description**, saved with **Save Changes**, and **Export Campaign** (see [Exporting a Campaign](#exporting-a-campaign))
- **Chat** — **Enable message cooldown**, off by default, makes everyone in the chat, you included, wait between messages, for the **Cooldown duration** you set (1 to 300 seconds). While someone waits, a line under their chat box counts down, such as "Wait 5s before sending another message"
- **Characters** — how this campaign's D&D characters are built, shown for a campaign whose game system is D&D 5e. Five switches, all on by default; turn them all off for the rules as written. **Gestalt characters**: a character advances in two classes at once, with the larger Hit Die, the saving throws of both and spell slots for both. **Ability scores up to 22** instead of 20. **A feat and +2 every fourth level**: levels 4, 8, 12, 16 and 20 give a feat and +2 to ability scores (or +1 to two) together, and the feat still gives its own +1; a class's extra improvement levels give the same pair. **Background ability scores go anywhere**: the increases a background gives go to any scores. **Any origin feat**: a character takes any origin feat, whatever the background. Changing a switch does not change characters already made
- **Members** — everyone in the campaign, the players you have invited who have not answered yet (under **Invited**, each with the date it runs out and an **×** to withdraw it), with **Invite Player**, the crown that hands the DM seat on (see [Handing the game to someone else](#handing-the-game-to-someone-else)) and the remove button (see [Removing a Player](#removing-a-player))
- **Danger Zone** — **Delete Campaign**, shown only to the campaign's owner (whether or not they are still its DM) and to administrators, once the campaign's name is typed to confirm. It deletes the maps, tokens, chat history and session records; characters stay with their owners, and each uploaded file moves to the personal library of whoever uploaded it

*Screenshot pending — Campaign settings panel.*

Campaign Settings and the other side panels, the Map Library, Token Manager, Spirit Layer, Atmosphere, the Creature Library, Token Templates and the token editor, close the same way: press **Escape**, click **Close** (the **×** at the top of the panel) or click outside the panel. While one is open, Tab moves only among its controls. A window a panel opens, such as **Invite Player**, closes alone on Escape and leaves the panel open.

### Inviting Players

To invite a player to your campaign:

1. Click **Invite Player** in the left sidebar, or on the **Members** tab of **Campaign Settings**
2. Type at least 2 letters of their display name in **Search by display name**, then pick them from the people who match. The search finds anyone on your instance whose name contains what you typed, and who isn't already a member, already invited, or waiting for an administrator to approve their account. If their whole name is one letter, type that letter: a single letter finds only people whose name is exactly that letter. It shows at most 20 people; if there are more, it says so, and typing more of the name narrows them down. They must have an account first
3. Optionally tick **Also email them an invitation**
4. The player sees the invitation under **Pending Invitations** on their dashboard. It runs out after 14 days if they have not answered; after that, or once you withdraw it from **Campaign Settings → Members → Invited**, you can invite them again

*Screenshot pending — Invite player flow.*

**About that checkbox.** It's off by default, and the invitation reaches them either way — the dashboard is what they actually accept from. Tick it only when a nudge in their inbox is genuinely useful; if they're sitting across the table from you, it isn't. If your instance has no mail server set up the option is greyed out and says so, rather than pretending to send something.

The email's subject line names your instance and nothing else ("You have a new campaign invitation on CozyVTT"); the campaign's name, its description and your display name are in the body. Each DM can have the instance send 20 invitation emails an hour. Past that, **Send Invitation** with the box ticked says so and how many minutes to wait; untick the box and the invitation goes through at once, without the email.

The search deliberately shows display names and profile pictures and not email addresses, and lists nobody until you type, so running a campaign doesn't become a way to collect everyone's address or a list of everyone on the instance. Two people can have the same display name; their profile pictures are how to tell them apart, and if neither has one, ask your player which they are.

When a player accepts, they'll choose which of their characters to bring. Once they've joined, their character appears in the **Campaign Roster** on the left sidebar.

> **Note:** If registration is closed on your instance, the platform administrator will need to create accounts for your players before you can invite them.

**Spectators.** A member can also be a spectator: someone watching the game without a character in it. A spectator sees the map as a player with no token does, can read and write in the chat and ping the map, and keeps private notes and dice macros of their own, but cannot roll dice or initiative, move or edit tokens, or edit a character sheet at the table, not even through a token that still names them from when they were a player: such a token is treated as nobody's, so they see it as any other player would and it gives them no sight on a lit map. A character they brought while a player stays in the roster, but they cannot edit it while they are a spectator; you can. They can still add one of their own characters to the roster, take one out, or delete it. Edit Token and the Token Manager offer only players as a token's controller. A token still naming someone who has since become a spectator, or left the campaign, says so in both (*not a player* in the Token Manager's list, *no longer a player* in **Controlled By**), and they cannot move it; choose a player or **Nobody (DM controls)**. Everyone you invite joins as a player, and the app has no control yet for making someone a spectator; the role can only be set through the API (`PUT /api/campaigns/{campaignId}/members/{userId}/role`).

### The Campaign Roster

The left sidebar's **Campaign Roster** shows all players currently in your campaign along with their assigned characters. It is a quick reference during sessions for names, character names and party composition — and it is also how you get a player's character onto the map.

**Moving a token to another map.** Switching maps offers to bring tokens along, a token's right-click menu offers **Move to Map…**, and in the Token Manager the map icon (**Move to another map**) opens **Move to which map?**. A token that moves keeps everything about it: its type, who controls it, its darkvision, hit points, conditions, notes and stat block.

**Placing a character.** Drag any character from the roster onto the canvas, in the top-down or the tactical view, or right-click it and choose **Add to Map**, which puts it on the free square nearest the middle of the current map. In a D&D campaign the token takes its speed from the character's sheet. Either works whether or not the character has a token picture: one without a picture is drawn as a coloured circle with its initial, the same as a creature with no art. The token is created as a **player** token, controlled by whoever owns the character while they are a player, so they can move it themselves; a character of your own, or one a spectator owns, is placed with no controller, so you move it. Only the controller can, and the map is drawn from the controller's point of view; change it any time in **Edit Token → Controlled By**.

**Hit points and the character menu.** A character with hit points on its sheet shows a bar on its roster card. You get **−5**, **−** (one down), **+** (one up) and **+5** buttons on every character; a player has them on their own character only. The minus buttons are damage: in D&D 5e and Pathfinder 2e they take temporary hit points first, as the rules do, and only what is left comes off the character's hit points. The plus buttons heal and never add temporary hit points. Click a character to read its sheet, or right-click it for **View Character Sheet**, **Roll...**, **Edit Character Sheet**, **Add to Map** and **Remove from Campaign**. Remove from Campaign takes the character out of the campaign and leaves it with its owner; you can do it to any player's character, and the player can bring it back with **Assign to Campaign** on their Characters page.

**Stacking tokens is a DM privilege.** Players are stopped from finishing a move on a square someone else is standing in — the rules say you cannot end your move in another creature's space, and the map now enforces it. When the creature there is one the player is not shown, the move is refused too, with no more than **The way is blocked**. You are exempt: place a rider on a mount, pile up a swarm or arrange scenery however you need to. A creature at zero hit points does not block anyone; it is drawn faded and can be stood on. Players only know a creature is down if they can see its hit points, so for them this applies to characters, their own tokens and creatures whose **Show HP bar** is on; a creature whose bar you keep off still looks standing to them, and still blocks its square, until you remove it. And if you do stack a token on top of a player's, they can still click the square and get their own token back.

**Who's actually here.** A small dot on each person's icon shows whether they're connected right now — green for in session, grey for not. It updates as people arrive and leave, so you can tell at a glance whether the quiet player is thinking or has dropped off. Someone with the campaign open in two tabs stays green until they close the last one.

This replaced the "X has joined the campaign" messages that used to appear in chat. Those fired on every page load and every momentary disconnect, so a player with a patchy connection could bury the conversation without saying a word. If your campaign still has a backlog of them, the **eraser button** at the top of the chat panel clears them for everyone — it only removes those notices, and leaves the rest of the conversation alone. Nothing was deleted automatically when you upgraded.

### Handing the game to someone else

Sometimes the person running the game needs to change: you are handing a
campaign to a co-DM, you are stepping back but the group plays on, or you want
someone else to narrate while you play a character for a session.

Open **Campaign Settings → Members** and click the **crown** next to whoever
should take over. You will be asked to confirm, because it takes effect at once.

What happens:

- **They become the DM** and get the DM's controls — maps, tokens, fog, the lot.
- **You become a player** in the same campaign. You keep your characters and
  stay at the table; you simply stop having the DM's controls.
- **It happens live.** Nobody has to reload. If you are both in the session when
  you do it, the controls move between you there and then.
- **Owning the campaign does not move.** If you created it, you still own it —
  which means you can still delete it, and you can be made DM again later.

**A campaign has exactly one DM**, so handing it over is a swap rather than an
addition. If you want two people running a game at once, that is not something
CozyVTT does yet.

> **Getting it back.** The new DM can hand it back the same way. And if the
> campaign is yours — you created it — you keep a way in regardless: an **Owner
> Settings** button appears in the top bar, holding the two things that stay
> yours, deleting the campaign and taking the DM seat back. It sits in the same
> place the DM's own settings button occupies. So handing the
> game over can never lock you out of your own campaign. If you are *not* the owner,
> ask the new DM, or your instance's administrator can move it for you.

---

## Preparing Your Maps

Good maps make great sessions. Here's how to get them into CozyVTT.

### Uploading Map Assets

Before you can use a map in your campaign, it needs to live in the **Asset Library**.

1. Open the **Asset Library** from your dashboard
2. Click **Upload Asset**
3. Choose your image file (JPEG, PNG, and WebP work great), at most 16,384 pixels on each side. An animated WebP map has limits on its frames as well (see [Asset Types](USER_GUIDE.md#asset-types) in the User Guide)
4. Set the type to **Map**
5. Set the scope to **Campaign** (shared with everyone in that campaign, who can browse it in the asset library straight away) or **Personal** (private to you until the players are shown something that uses it)
6. Give it a descriptive name — you'll thank yourself later when you have twenty maps
7. Add tags if you like (e.g., "dungeon", "outdoor", "tavern")
8. Click **Upload**

*GIF pending — Uploading a map to the asset library.*

### Adding Maps to Your Campaign

Once your map is in the asset library:

1. Inside your campaign, click **Map Library** (the map icon) in the header
2. The Map Library panel opens
3. Click **Create Map**, pick your uploaded image (or click **Upload New** to add one, choosing where it goes as below) and check the grid settings. If the squares chosen would stretch the picture out of shape, the window says so and offers the squares that keep it
4. The map is now available to switch to at any time

**A map without a picture.** Under **Start from** in **Create Map**, choose **Blank ground** (a name, a size and one ground all over: grass, dirt, stone and so on) or **A ready scene** (a forest clearing, a village square, a dungeon hall, a tavern inside, a cave or a bridge over a river, each with its own size, walls and doors, to change as you like). Both work in the top-down view too. Build on them as described under [Building a scene](#building-a-scene). You can give such a map a picture later in **Edit Map**; the ground you painted then lies over it. **Export UVTT** needs a picture, so it does not work on a map without one; a campaign export carries the whole scene.

**Where an Upload New picture goes.** The upload window offers two places for the map picture, and for the spirit layer picture, with a line under each saying what it means. **Personal** is selected at first.

| Choice | Who can see the picture | When you leave the campaign or delete your account |
|---|---|---|
| **Personal** | You, in your own library. Players see it only once you switch to the map, and whoever is the campaign's DM sees it on every map. | It stays yours, so the table loses it. Once you leave the campaign, nobody in it can load it, the new DM included: maps using it show "Failed to load map image" until the DM picks another picture in **Edit Map**. If you delete your account after handing the DM seat over, the file is kept, owned by no one: when this campaign is the only one using it, it becomes the campaign's own and the table goes on seeing it (if you are still in the campaign); otherwise nobody in the campaign can load it, and only an administrator can open it. |
| **Campaign** | Everyone in the campaign, in the campaign's library, at once, before you switch to the map too. | It stays with the campaign, for the table and whoever runs it next. |

Handing the DM seat over and staying in the campaign as a player changes nothing: the new DM and the players still see your **Personal** pictures. If you mean to leave, move the pictures your maps use to **Campaign** in the Asset Library first, while you are still the DM.

You can change a map's **Width**, **Height** and **Grid Size** later with the **pencil** (Edit map) in the Map Library. Walls, doors and lights move with the picture, so they stay on it. Changing the **Width** or **Height** resets that map's fog of war to fully covered and forgets what every player has explored of it; changing only the **Grid Size** keeps both. Whatever you change on the map on screen, its picture and name included, reaches your players at once.

**Map size limits.** A map can be:

| Setting | Smallest | Largest |
|---|---|---|
| Width and Height (grid squares) | 1 | 500 |
| Grid Size (pixels per square) | 10 | 500 |
| Feet per square (**Grid Scale**) | 1 | 100 |

Create Map and Edit Map offer nothing outside these, and applying a **Grid detected** suggestion keeps it inside them. A Universal VTT file whose map is more than 500 squares on a side is refused when you import it.

A map holds up to **1,000 tokens**. Adding one more, or moving tokens onto a map that would take it past 1,000, is refused with a message; a map that already had more before version 1.5.1 keeps them, and you can still move, edit and remove them.

A map made before version 1.5.1 may be larger than this. It still opens, and Edit Map still saves changes that leave its size alone, but fog of war and explored areas cannot be turned on for a map with more than 250,000 squares (500 by 500). Turning either on there says so, and a map that already had fog on shows none. To use fog on it, make it 500 squares or fewer on each side in Edit Map.

*Screenshot pending — Map Library panel with multiple maps.*

### Switching Maps

Open the **Map Library** and click **Set Active** on the map you want. This immediately updates the view for all connected players — no need to coordinate. When there are tokens on the map on screen, you are first asked which to bring along. If they cannot be read (a dropped connection, say), the switch stops and the Map Library says why; click **Set Active** again.

*GIF pending — Switching maps, showing player view update.*

Plan your map order loosely in advance (forest → cave entrance → dungeon interior), but don't worry about locking anything in. You can switch maps freely during a session.

### Map Best Practices

- **Resolution matters** — Maps look best at 70–100 pixels per grid square. Going higher increases load time without visible benefit at normal zoom levels.
- **Label your maps** — Use descriptive names like "Session 3 - Goblin Cave" rather than "map_final_v3.png"
- **Prepare ahead** — Load all maps you might need before the session starts so there's no fumbling during play. Players cannot see a map until you switch to it: its walls, lights and tokens stay yours alone while you prepare it, and so does art uploaded as **Personal**. **Upload New** in the Create Map window puts the map image, and the spirit layer image, in your **Personal** library unless you choose **Campaign**, so a map you prepare stays a surprise (see [Adding Maps to Your Campaign](#adding-maps-to-your-campaign) for what each choice means when you leave). Art in the campaign's library is not hidden: anyone in the campaign can browse **Campaign** assets, so a map picture you upload as **Campaign** from the Asset Library can be seen there before you switch to the map, as can a token image uploaded from inside the campaign. A map made with **Import UVTT** always puts its picture in the campaign's library, so move that picture to **Personal** straight after importing (see [Importing a Universal VTT file](#importing-a-universal-vtt-file))
- **Keep backups** — Export important maps so you can recover them if needed
- **Your campaign's library** — In the Asset Library you can delete or move any asset in your campaign's library, the ones your players uploaded included. Only the player who uploaded one can move it to **Personal**, since that is their own library and would take it out of the campaign
- **Deleting art a map uses** — Delete in the Asset Library asks first. If a map, a token, a character, a template, a creature, the campaign's ambient sound or the sound of one of its times of day still uses the file, a second window lists them (you see names for the campaigns you run, your own characters and shared character templates; anything else is only counted) and removes it only if you choose **Delete anyway**. A map whose picture you delete this way shows "Failed to load map image" until you choose another in **Edit Map**, and a deleted file cannot be brought back

---

## Setting Up Tokens

Tokens are the visual representations of everyone (and everything) on the map.

### Opening the Token Manager

Click **Token Manager** (the crossed-swords icon) in the campaign header to open it.

*Screenshot pending — Token Manager panel.*

### Creating a Token

The Token Manager opens on the form for a new token. Fill in what applies, then click **Place on Map**; the token appears in the middle of the current map, ready to move into position.

- **Token Type** — **Player**, **NPC / Creature** or **Object**
- **Character** — for a Player token, the character it stands for, listed by name with its owner in brackets. The token then opens that character's sheet and rolls with its numbers. Picking one names the token after the character if you have not typed a name, sets **Controlled by** to its owner while they are a player, and uses the character's token picture if you pick no image. **No character** leaves the token linked to nothing. Dragging a character from the roster, or **Add to Map** on it, does the same in one step
- **Token image** — Upload one, pick a token image from your library, or leave it empty for a placeholder
- **Token Name** — Shown when anyone points at the token
- **Display Mode** — Pog, Top-Down or Full Art (see below)
- **Disposition** (Friendly, Neutral or Hostile), **HP Max** (0 means no HP bar; once it is above 0, **Show HP bar to players** appears, ticked by default) and **Initiative** — for creatures
- **DM Notes** (never shown to players) and **Hidden from players on placement** — for creatures and objects
- **Size (grid cells)** — Small/Med, Large or Huge
- **Darkvision** — How far the token sees with no light, in grid squares (0 = none; at the usual 5 ft a square, 12 = 60 ft, and the hint works it out for the map's own scale); not offered for Objects
- **Controlled by** — Which player may move it

*Screenshot pending — Token creation form.*

### Token Roster

The **Token Roster** (visible only to you, in the left sidebar) lists all tokens on the current map. Point at a token in the list for its actions: edit it, hide or show it, obscure or reveal its identity, duplicate it, or remove it. The buttons stay visible on a touch screen and while you tab through them. If an action fails, a message pops up saying what went wrong. Removing a token, here, in the Token Manager, in the quick editor or with **Remove from Map** in the token's right-click menu, asks first and names the token.

### Placing Tokens on the Map

Tokens aren't automatically placed on the map. Where they come from depends on what they are:

- **Player characters** — drag one from the **Campaign Roster**, or right-click a character there and choose **Add to Map**.
- **NPCs and monsters** — the **Place on Map** button on a creature in the **Creature Library**, or on a token template. Each goes on the free square nearest the middle of what you see on the map, leaving out squares nothing can stand on, and a second creature of the same name is numbered (Goblin Warrior, Goblin Warrior 2) so the tracker and the log tell them apart.
- **Anything you built yourself** — **Place on Map** in the **Token Manager**.

Everything except a character dragged from the roster lands in the middle of the current map. Move it where it belongs the way you move any token: **click** it to pick it up, move the pointer to the square, and **click** that square to put it down. Letting go of the mouse button does not put a token down, so there is no need to hold it. Right-click, press **Esc**, or move the pointer off the map, to put the token back where it was. You can move any token at any time, a paused or ended session included.

*GIF pending — Placing a token and moving it into position.*

### Token Display Modes

Tokens support three display modes that control how they appear on the map:

| Mode | Appearance | Best for |
|------|-----------|----------|
| **Pog** | Circular token with the image cropped to a circle | Classic tabletop token style |
| **Top-Down** | Image rendered from above, no border | Overhead dungeon art, top-down tokens |
| **Full-Art** | Full rectangular image shown at token size | Character portraits, scenic tokens |

Choose the display mode in the Token Manager's **Add Token** section when you place a token. It can't be changed once the token is on the map.

**Colored-Letter Placeholders:** Tokens without an image show a colored circle with the first letter of the token's name. Player tokens are blue; creatures are red when hostile, teal when friendly and amber when neutral; objects and creatures with no disposition are grey — making it easy to distinguish dispositions at a glance. An obscured token keeps its color and letter on your own map, with a small **?** badge as a reminder; players who do not control it, and **Preview Player View**, see a grey circle with a question mark whatever it is.

### Editing Tokens During Play

Right-click any token on the map and choose **Edit Token**, or click the pencil beside it in the Token Roster, to open the quick editor. On a touch screen, a long press on a token (half a second, without moving your finger) opens the same menu as a right-click. It opens for player, NPC and object tokens; the HP, stat block and disposition sections are shown for NPCs. From here you can:

- Update HP (current, max, and temporary). The minus buttons are damage and take temporary hit points first, and only what is left comes off the creature's hit points, as on a character's roster card; the plus buttons heal and never add temporary hit points
- Rename the token
- View and edit the stat block (for NPC tokens with creature template data). An edit is saved a moment after you stop typing, or straight away when you click out of the stat block, switch it back to **View** or close the editor
- **Change the token image** — click the token avatar in the editor's header to open the image picker
- **Save the image back to the creature template** — so future placements of that creature reuse the same image
- **Hide from Players** or **Show to Players**, the same switch as the eye in the roster and as **Hide from Players** / **Reveal to Players** on the right-click menu
- **Obscure Identity** or **Reveal Identity**, the same switch as on the right-click menu, in the roster and in the Token Manager (see [Obscuring a Token's Identity](#obscuring-a-tokens-identity))
- Set which way the token faces in **Facing**, in degrees clockwise (see [Turning a Token](#turning-a-token))
- Apply or remove conditions. A D&D 5e campaign is offered all fifteen D&D 5e conditions, the same set the character sheet uses, and a Call of Cthulhu campaign the sheet's five: Major Wound, Dying, Unconscious, Temporary Insanity and Indefinite Insanity. In every game system you can also type a condition of your own, such as *Frightened 2* or *Blessed*, and press Enter or **+** to add it; it can be up to 60 characters, and a token can carry up to 50 conditions. Typing a listed condition adds the listed one, and one the token already has is not added twice. Click a condition above the list to take it off. Each one shows as a small amber badge above the token — a two-letter code, so **PA**ralyzed, **PO**isoned, **PE**trified and **PR**one stay distinguishable at a glance. Past four, the rest collapse into a grey **+N** badge so the row never grows wider than the token. Anyone can hover a token to read its conditions in full, players included — they can't act around a condition they can't identify

If a change cannot be saved, for example while the connection is down, a message says why. A button or a list goes back to what it was; what you typed into a box (the name, initiative, notes or the stat block) stays there, so you can put it right and save it again. Changes made to the token elsewhere while the editor is open, by you in another tab or by a player on their own token, show as they arrive. **Hide from Players** and **Obscure Identity** change only once the change is saved, and always show the token as your players have it, however it was last changed.

*Screenshot pending — NPC quick editor popup with image picker.*

#### Turning a Token

A token can face any direction, to show which way a creature is looking or a cart is pointing ([#89](https://github.com/CheekyChinchilla/CozyVTT/issues/89)):

- **Right-click the token** and choose **Rotate Left** or **Rotate Right** to turn it 45 degrees. The menu stays open, so press again to keep turning.
- **For an exact angle,** open **Edit Token** and type it in **Facing**, in degrees clockwise: 0 is the picture as uploaded, 90 a quarter turn to the right. A full turn wraps round, so 405 becomes 45.

The token's picture turns, or its letter when it has no picture. Its rings, hit point bar and condition badges stay upright so they stay readable. Everyone at the table sees the turn at once. A player can turn a token they control the same way, from its right-click menu. Players who don't control an obscured token see it facing straight up, since which way it faces could give it away. **Duplicate Token**, **Move to Map…** and a campaign export keep the facing; a token placed from a token template starts facing up.

#### Changing a Token's Image

1. Right-click the token on the map and choose **Edit Token**
2. Click the token avatar (top-left of the editor) — a hover overlay with an image icon appears
3. The **Image Picker** opens, showing the token images you have access to: platform-wide assets, your own uploads, and assets from campaigns you're a member of, newest first. Type in its search box to find one by part of its name or a whole tag, or press **Load more** under the pictures for older ones
4. Select an image, or click **Upload** to upload a fresh asset
5. Click **None** to remove the image and revert to a colored-letter placeholder

The map updates immediately for everyone at the table — no one needs to refresh. This changes only that one token; to change the image every future placement uses, edit the creature template instead (see [Creature Token Images](#creature-token-images)).

A player's character carries a token picture of its own, on its sheet. When its player changes it, every token of that character follows, except in a campaign where they are a spectator. When you change it, with **Edit Character Sheet** from the roster's right-click menu, only the character's tokens on the maps of campaigns you run change; tokens it left in a campaign someone else runs keep their picture.

#### Saving an Image to a Creature Template

After setting a token's image, you can save it back to the creature template so every future placement of that creature uses the same image:

1. In the quick editor, below the token image, click **Save image to creature template**

**SRD creatures are read-only.** If the token is based on an SRD creature, CozyVTT will automatically create a custom duplicate of that creature for your campaign:

- You'll be prompted to **name the duplicate** (e.g., "Ancient Red Dragon (Fire Variant)"), then click **Create & Save Image**
- If a duplicate of that SRD creature already exists in your campaign, a warning appears asking if you want to create another
- The new custom creature gets the image, and the token is relinked to it
- Future placements from the Creature Library use the custom version with the image

### Rolling for NPC Tokens

Right-click an NPC token on the map (DM only) and choose **Roll...** to open the NPC roll picker. It surfaces every rollable option from the token's stat block:

- **Ability checks** — STR, DEX, CON, INT, WIS, CHA (1d20 + ability modifier)
- **Saving throws** — all six saves. A proficient save is marked ●, an expert one ◆
- **Skills** — the skills the stat block records a bonus for, each labelled with the ability it uses. Anything else is covered by the ability checks above
- **Combat** — attack rolls (`+N to hit` parsed from action descriptions) and damage rolls (every `XdY+Z` expression extracted from each action)

For d20 systems (D&D 5e, PF2e) the picker also has an **Advantage / Disadvantage** selector that rewrites the dice expression before rolling (`2d20kh1` / `2d20kl1`). Pathfinder 2e shows the same selector labeled **Fortune / Misfortune**.

> **Tokens linked to a player's character** are the exception. They roll from the character sheet rather than from a stat block, so their menu offers the sheet's own **Roll...** and a **View Character Sheet** entry instead of the NPC picker. Both used to be listed at once, which put two identical-looking **Roll...** entries on the same menu. Both are offered only while the character is in this campaign: a token keeps its character after the character leaves, and then offers neither. A sheet that cannot be loaded says why.

> **Spending a player's hit dice.** A D&D 5e character's menu includes a **Hit Dice** section, and choosing one rolls a single die plus their Constitution and takes one off their pool — on *their* sheet, not a copy of it. That is deliberate, so you can cover a short rest for someone who isn't at the table, but it is a change to their character rather than just a roll. The hit points are not applied automatically; use the **+** on their roster card for the amount rolled.

> **Changing a character someone has open.** Hit points you change from the roster, and hit dice you spend, reach a sheet that player has open to read straight away. If they have it open in the editor, their next save is refused rather than putting the old values back. Their editor stays open, puts their own changes onto the new version, which keeps the hit points you set, and asks them to confirm before saving; where you both changed the same thing, they choose which to keep. The same goes the other way when you are editing a sheet the player changes, including one opened with **Edit Character Sheet** from the roster's right-click menu.

**What each system offers.** The rolls on the menu depend on your campaign's game system, because not every system has something meaningful to compute from a stat block:

| System | Stat-block rolls |
|---|---|
| D&D 5e | Full — abilities, saves, skills and combat, with bonuses derived from ability scores and Challenge Rating |
| Pathfinder 2e | Full — using the modifiers printed on the stat block, with Fortitude/Reflex/Will saves |
| Call of Cthulhu 7e | Custom Roll only — a percentile system has no d20 rolls to offer |

If a token doesn't have a stat block, or you're running one of the systems above that offers none, there's a custom roll box at the bottom of the picker — type any valid dice expression (e.g. `3d8+2`) and an optional label, then click **Roll**. The result appears in the **Dice** panel for everyone, with the token's name as context (e.g. *"Goblin: Scimitar Damage = 5"*); an obscured or hidden token, or one on the spirit layer, is named *Unknown creature* there, since the Dice panel reaches players who are not sent it.

*Screenshot pending — NPC roll picker with stat-block-derived options.*

### Roll History

The **Dice** tab keeps the rolls made in your campaign in a scrolling list, oldest at the top and newest at the bottom. It's stored on the server, so it survives a refresh, a navigation away and back, and a dropped connection — yours and your players'. Come back the next evening and last session's rolls are still there, initiative rolls included. An initiative roll for a token not every player can see (hidden, on the spirit layer, or on a map you have not switched to) is kept as a secret roll: you and whoever rolled it see it.

**What each person sees.** Players see the open rolls plus their own secret ones. You see everything, including your players' secret rolls, marked as such — the same oversight you have live. That filtering happens on the server, so a player reloading the page never picks up a roll they weren't meant to see.

**Personal notes are the exception.** The **Notes** tab gives every member their own Markdown notes for the campaign, and those you cannot see — not through the interface, and not by any request the app will answer. It is the one place a player has that you have no window into, deliberately: unlike a secret roll, nothing about a player's private planning needs settling by you. You get the same tab for your own notes, equally private from them.

Your players are told this plainly now. The secret-roll checkbox used to read "only you can see", which was not true and set an expectation you could not keep; it reads "hidden from other players" instead, and the confirmation says your DM can still see it. Nobody is going to be surprised later that you were watching.

**Clearing it.** Only you can, using the **Clear** button (with a trash icon) at the top of the Dice panel, and confirming with **Clear History**. It empties the panel for everyone and stays empty when they reload. The rolls aren't destroyed — they're hidden from the panel from that point on, so a dispute about what someone rolled an hour ago is still settleable from the database. Ending a session does *not* clear history; if you want a clean slate, clear it yourself.

> **One exception.** While a session is **paused**, players' rolls from the **Dice** tab are worked out in their own browser and never sent to the server — that's deliberate, so a paused table can still fiddle with dice without it counting. Those rolls aren't in the history and won't survive a refresh. A roll from a character sheet, the roster or the map's **Roll...** menu still goes to the table as usual.

### Managing Token Visibility

Some tokens shouldn't be visible to players until the right moment. A token on the spirit layer is seen only by players in the spirit realm (see [The Spirit Layer](#the-spirit-layer)).

To hide a token from players entirely, right-click it on the map and choose **Hide from Players**, open **Edit Token** and choose the same, or click the eye beside it in the Token Roster. All three work for any token, whether it is a character, a creature or an object. A creature or an object can also be placed already hidden: tick **Hidden from players on placement** in the Token Manager, which is how you stage a monster in a room before the table knows it is there. A hidden token is never sent to players at all, so it cannot be found by pointing at its square or by reading the page, and it stops lending its sight to any player view or preview. **Show to Players** (**Reveal to Players** on the right-click menu) puts it back.

### Obscuring a Token's Identity

Sometimes the table should see that something is there without knowing what: a creature the party has not identified, a shape in the dark, an ally in disguise. Right-click the token and choose **Obscure Identity**, or use the same switch in **Edit Token**, the Token Roster or the Token Manager. Players who do not control the token then see a plain grey shape with a question mark where it stands, the hover card calls it an unknown creature, and so does its row in the initiative tracker. Its name, picture, conditions, hit points, disposition, facing, who controls it and what kind of token it is are not sent to their browsers at all, so nothing can be read from the page either. You keep seeing the token as it is, with a small **?** badge as a reminder, and **Preview Player View** shows you the shape the table sees. Rolls you make for it from its stat block, and its initiative roll, appear in the dice log as *Unknown creature*; the roll's label and dice still show, so when the attack's name would give the creature away, use a custom roll with a plain label. A roll a player makes from their character's sheet is headed with the character's name, with the player shown beside it as *(rolled by …)*, so obscuring a player's token hides the token, not the player or their character. **Reveal Identity** puts everything back.

Obscuring is a switch you set by hand. It does not follow the light, since the rules have no half-seen state between dim light (a creature is lightly obscured) and darkness (heavily obscured), and a player's own token is never obscured to them.

---

## The Creature Library

The Creature Library is your DM-side catalog of creature templates — stat blocks, images, and metadata ready to place on the map as NPC tokens.

### Opening the Creature Library

Click **Creature Library** (the skull icon) in the campaign header's DM toolbar to open the Creature Library panel. The toolbar's buttons are icons; point at one to see its name. The library shows all available creature templates: both **SRD creatures** (the creatures of the D&D 2024 System Reference Document) and **custom creatures** you've created for this campaign.

### SRD Creature Seeding

The first time you open the Creature Library on a new server, it may be empty. An administrator clicks **Import D&D 5e SRD Creatures** to fill it with the 330 creatures of the D&D 2024 System Reference Document, which come with CozyVTT: nothing is downloaded. This populates the library with ready-to-use creatures, for every campaign on the server.

**Only an administrator can run the import**, because every campaign on the server shares what it adds. If you are a DM but not an administrator, the empty library says so instead of offering the button: ask your server's administrator to open the Creature Library in any campaign of theirs and import the creatures, and they appear in yours too.

- The button names the system it imports because it always seeds **D&D 5e** content, whatever system your campaign uses. It stays available in any campaign — a D&D stat block is a reasonable starting point for homebrew — but you'll be importing D&D monsters
- Seeding takes a few seconds — a progress indicator shows while it runs
- **A library imported before the 2024 creatures** holds the 2014 ones. An administrator sees a note at the foot of the library with **Update to the 2024 creatures**: it gives each creature its 2024 stat block, keeping its picture, and removes the SRD creatures the 2024 rules do not have, along with any favourites on those. Custom creatures, and tokens already placed on maps, are not changed
- SRD creatures are **global** (shared across all campaigns on the instance) and **read-only**
- You can duplicate any SRD creature to create an editable custom version
- The button is offered only while no SRD creatures have been imported, so it disappears once they are in. An import that runs again adds no creature twice, and on a library seeded before CozyVTT 1.1.1 it fills in each SRD creature's hit points; custom creatures are never modified

### Browsing and Searching

The library supports:

- **Search** — Type in the search bar to filter by creature name
- **Source filter** — **SRD (Official)** for imported creatures, or **Custom / Homebrew** for your own
- **Challenge Rating filter** — Narrow down by CR
- **Game system filter** — Defaults to your campaign's own system, so a Call of Cthulhu table isn't scrolling past 300 D&D monsters. Switch it to **All game systems** to browse everything — useful when you want to adapt a stat block from another system. Creatures saved without a system recorded always appear, whichever way this is set
- **Pagination** — Results load in pages; scroll down and click **Load More** to fetch additional creatures

> **Library looks empty in a non-D&D campaign?** Only D&D 5e ships SRD content, and the library defaults to your campaign's system. The empty state offers a one-click switch to **All game systems**.

### Favorites

Star your most-used creatures for quick access. Click the **star icon** next to any creature in the library to favorite it. Favorites are stored **per-campaign, per-user** — your favorites in one campaign don't affect another.

Favorites appear in a collapsible **"Favorites"** section at the top of the Creature Library panel, above the main creature list. Expand it to see all your starred creatures with one click.

> **Note:** Favorites are per campaign — starring a creature in Campaign A does not star it in Campaign B.

### Placing Creatures on the Map

Click any creature in the library to expand its details, then click **Place on Map**. A new NPC token is created on the free square nearest the middle of what you see on the map; press it again for another beside it. Tick **Place hidden from players** first to place creatures the players do not see until you show them (**Show to Players** in the token's menu). The new token has:

- The creature's name
- Its stat block (viewable and editable in the quick editor)
- Its hit points, taken from the stat block's **HP Max** (creatures with no HP recorded start at 10 — adjust in the quick editor)
- Its HP bar **shown to players**; untick **Show HP bar to players** in Edit Token to keep its hit points secret
- Its image (if one has been associated)
- Default disposition from the template (hostile, friendly, or neutral)
- Display mode from the template (pog, top-down, or full-art)

### Creating Custom Creatures

Click **Create Custom** at the top of the Creature Library to create a custom creature template. Fill in:

- **Name** — Required
- **Stat Block** — The creature's combat stats (AC, speed, ability scores, attacks, etc.)
- **HP Max** — Hit points given to tokens placed from this creature
- **Challenge Rating** — Chosen from a list. Used for filtering, and in D&D 5e it also sets the creature's proficiency bonus — see [Saving Throws and Skills](#saving-throws-and-skills) below
- **Saves & Skills** — Tick which ones the creature is proficient or expert in; the bonuses are worked out for you
- **Creature Type** — Optional (e.g., beast, undead, fiend)
- **Token Image** — Optional. Click **Browse Assets** to pick from token images already in your asset library, or **Upload New** to add one. See [Creature Token Images](#creature-token-images) below
- **Size** — Grid size (default 1×1)
- **Disposition** — Hostile, friendly, or neutral
- **Display Mode** — Pog, top-down, or full-art

Custom creatures are scoped to your campaign and fully editable. **Delete** on a custom creature asks first, naming it; tokens already on a map keep their own copy of its stats. A custom creature belongs to the campaign: if the account that made it is deleted, it stays in the campaign's library, and whoever runs the campaign can still edit or delete it.

A stat block can hold up to 64 KB of text in all, about ten times the largest creature in the SRD (the Vampire). That is room for very long homebrew descriptions; a stat block over it is refused when you save it, with a message saying it is too large (64 KB maximum). If a very long stat block will not save, shorten its text and try again. Each box also stops at its own limit as you type:

| Box | Longest |
|---|---|
| Name, Creature Type, Speed, a trait's or action's name | 200 characters |
| Alignment | 100 characters |
| Damage Vulnerabilities, Resistances and Immunities, Condition Immunities, Senses, Languages | 500 characters each |
| A trait's or action's description, Notes | 5,000 characters |

Each list of traits, actions, bonus actions, reactions or legendary actions holds up to 50 entries. When the server refuses a creature or template for any other reason, the form shows that reason, naming the field it is about.

### Saving Throws and Skills

Rather than typing a number for each save and skill, you tick what the creature is
good at and CozyVTT works out the bonus. This applies everywhere a stat block is
edited: the Creature Library, the Token Template editor, and the quick editor on a
token already on the map.

**In D&D 5e**, each row has two checkboxes:

- **P (Proficient)** — adds the creature's proficiency bonus
- **E (Expertise)** — doubles it. Available only once Proficient is ticked

The bonus shown beside each row is the total that gets rolled, and it is the
ability modifier plus whatever proficiency you've ticked. A commoner with Wisdom
14 who is proficient in Perception shows **+4** — +2 from Wisdom, +2 from
proficiency. Make her an expert and it becomes +6.

**Where the proficiency bonus comes from.** It's derived from Challenge Rating,
on exactly the same scale a player character's comes from level — a CR 7 monster
gets the same +3 a 7th-level character does. It's shown at the top of the section
with its source ("From CR 1/4"), and changing the CR or an ability score updates
every derived bonus immediately.

| Challenge Rating | Proficiency Bonus |
|---|---|
| 0 – 4 (including 1/8, 1/4, 1/2) | +2 |
| 5 – 8 | +3 |
| 9 – 12 | +4 |
| 13 – 16 | +5 |
| 17 – 20 | +6 |
| 21 – 24 | +7 |
| 25 – 28 | +8 |
| 29 – 30 | +9 |

**Overriding a value.** Homebrew doesn't always follow the table, and a few
published creatures don't either. Click the **pencil** on any row to type a value
directly; the **↺** button puts it back to the derived one. If an override is far
outside what the creature's abilities and CR could support, it's marked with a
warning triangle — the value is still saved, it's just flagged so a typo doesn't
pass unnoticed. You can also override the proficiency bonus itself.

**Existing creatures keep their numbers.** SRD creatures and anything you made
earlier are read, not rewritten. CozyVTT works backwards from the printed bonus to
show the right checkboxes — an SRD Goblin opens already showing Stealth as
expertise, still at its printed +6. Where a printed value doesn't fit the rules
(the Night Hag is one), it's kept exactly as published and shown as an override.
Change its Dexterity or CR and the bonuses it is proficient in follow: give that
Goblin Dexterity 16 and its Stealth becomes +7.

**In Pathfinder 2e** this section looks different, because PF2e works
differently: creature stat blocks print final modifiers rather than deriving them
from proficiency ranks. You'll see **Fortitude, Reflex and Will** instead of six
ability saves, a **Level** instead of a Challenge Rating, **Attribute Modifiers**
(Str +4, Dex -1) instead of ability scores, and you enter each modifier directly.
CozyVTT warns if a number looks far off for the creature's level, but never
changes it. The stat block then reads as Pathfinder prints one: its level, its
modifiers, and Fort, Ref and Will. A D&D creature used in a Pathfinder campaign
keeps its Challenge Rating, shown as CR.

### Editing Custom Creatures

Click the **pencil icon** (Edit creature) next to any custom creature in the library to open it for editing. You can update any field — name, stat block, saving throws and skills, image, disposition, display mode, and all advanced stats (traits, actions, legendary actions, etc.).

SRD creatures cannot be edited directly. Duplicate them first, then edit the copy.

### What Combat Reads From an Action

In a D&D 5e campaign the server resolves a creature's actions from their text, so the wording decides what it can do for you. While you edit a creature on the map (**Edit Token**, then **Edit** beside **Stat Block**), one of your own in the Creature Library or a token template, each action, bonus action, reaction and legendary action says what was understood, a moment after you stop typing:

- **The server resolves:** followed by it in plain words, such as "Melee attack +5, reach 5 ft, 2d6 + 3 slashing" or "DC 13 Dexterity save, everyone in a 15 ft cone, 6d6 fire, half on a success; Recharge 5-6". This is what a fight will roll. A line below names anything in the text that is still yours to apply.
- **Read as text only: the table resolves it.** The words are shown, and nothing is rolled for you.

Write as the 2024 rules do and it is read. The 2014 wording is read too.

| To have | Write |
|---|---|
| A melee attack | Melee Attack Roll: +5, reach 5 ft. Hit: 10 (2d6 + 3) Slashing damage. |
| A ranged attack | Ranged Attack Roll: +5, range 30/120 ft. Hit: 8 (2d4 + 3) Piercing damage. |
| A save with an area | Dexterity Saving Throw: DC 13, each creature in a 15-foot Cone. Failure: 21 (6d6) Fire damage. Success: Half damage. |
| An action that must recharge | "(Recharge 5–6)" at the end of its name |

**Melee attack**, **Ranged attack** and **Save with an area**, below each list, add an entry already worded that way: change its name and numbers.

**Areas.** When the text makes every creature in an area save, the attack menu draws the area toward the creature you click and takes in everyone there, friend and foe. When it leaves someone out ("each enemy", "each creature that isn't an Undead"), you choose who saves, one use at a time. A Line is drawn one square wide, whatever width the text gives.

The Creature Library's own form shows the same readings and templates, under **Advanced Stats**. Campaigns of other game systems do not have them.

### Creature Token Images

The **Token Image** field in the creature editor gives you two ways to set a picture:

- **Browse Assets** — opens a grid of the token images already available to you. Use the search box to filter by name, then click one to select it. Click it again to deselect.
- **Upload New** — adds a new image. The upload dialog opens pre-set to a **token** asset scoped to **this campaign**, which is what you usually want: everyone in the campaign can then use it, and it appears in Browse Assets from then on. You can change the type or scope in the dialog if you need to.

The grid only ever shows images you have access to: platform-wide assets, your own personal uploads, and assets belonging to campaigns you're a member of. Uploads are validated by their actual file contents rather than their file extension, so renaming a document to `.png` won't get it through.

*Screenshot pending — Creature editor with the token image picker expanded.*

Whatever you choose here becomes the default image for every token placed from that creature. To change the image on a single token that's already on the map without touching the template, use the quick editor instead — see [Changing a Token's Image](#changing-a-tokens-image).

### Duplicating SRD Creatures

To customize an SRD creature without modifying the original:

1. Click the creature in the library to expand it
2. Click **Duplicate**
3. A new custom copy is created with "(Custom)" appended to the name
4. Edit the duplicate freely — change stats, add an image, rename it

---

## Token Templates

Token templates let you save reusable token configurations — image, stats, HP, size, disposition, and more — so you can place them on any map without re-configuring each time.

### Opening the Token Template Library

Click **Token Templates** (the stamp icon) in the campaign header. The panel slides open from the left, like the Creature Library.

### Creating a Template

There are two ways to create a template:

1. **From the library** — Click **New Template** and fill in the form: name, image, type (NPC/player/object), disposition, display mode, size, HP, notes, and optional stat block.
2. **From the map** — Right-click any token on the map and select **Save as Template**. This captures the token's current image, type, disposition, display mode, size, HP, notes, and stat block.

**Max HP** is the template's hit points. **Show HP Bar** only decides whether players see them, so a monster can have hit points with its bar hidden. Leave Max HP empty for something that has no hit points, such as a chest.

### Placing Templates on a Map

Expand a template in the library and click **Place on Map** to create a new token from the template on the current map. The token inherits all of the template's properties.

### Editing and Deleting Templates

Expand a template and click the **pencil** (Edit template) to modify its properties, or **Delete** to remove it permanently. Delete asks first, naming the template.

**Save Changes** changes only what you edited. A template saved from a wounded token keeps its current hit points when you rename it, and changing Max HP keeps a full template full. Changing an NPC template to another type removes its stat block.

For **NPC-type templates**, the edit form includes the full stat block editor — AC, ability scores, saves, skills, traits, actions, bonus actions, reactions, and legendary actions — so you can build a complete monster once and reuse it across maps and campaigns. Saves and skills work exactly as they do in the Creature Library: tick what the creature is proficient in and the bonus is derived from its ability scores and Challenge Rating (see [Saving Throws and Skills](#saving-throws-and-skills)). The right-click NPC roll picker (see [Rolling for NPC Tokens](#rolling-for-npc-tokens)) reads from the same stat block, so a template with a well-filled-in action list gets clickable attack and damage rolls automatically.

### Copying Templates to Another Campaign

If you DM multiple campaigns, you can copy a template from one campaign to another. Expand the template, click **Copy**, and pick the target campaign from the list. A message at the top of the library names the campaign the copy went to, or says why it could not be made. You must have the DM role in both campaigns.

---

## Campaign Export & Import

Export your campaign as a portable `.cozyvtt` archive and import it on another CozyVTT instance — or use it as a backup.

### Exporting a Campaign

1. Open the campaign and click **Campaign Settings** (the gear icon)
2. In the **General** tab, scroll to the **Export Campaign** section
3. Optionally toggle **Include audio assets** (off by default to reduce file size). It adds the sound your atmosphere plays: the track of each time-of-day period and the ambient track
4. Click **Export Campaign**
5. In Chrome and Edge, choose where to save the file; the archive is written there as it arrives. Other browsers download it as they would any file, and save it once it has all arrived

A large campaign takes as long to export as your connection needs; nothing gives up after a set time. Choose where to save within a minute or so: on a large campaign, the web proxy that comes with CozyVTT gives up on a download that nothing has taken for longer than that, and the export has to be started again.

**Size limit.** A campaign archive can hold up to **500 MB** of pictures, sound and campaign data, which is the most an import accepts. If the campaign's files add up to more, **Export Campaign** says how large they are instead of making an archive no server could import. If leaving out audio would bring it under the limit, the message says so; otherwise remove maps or pictures the campaign no longer uses and export again. Each person can export 20 campaigns an hour, one at a time.

**What's included:**
- All maps (images, grid settings, built scenes, wall segments, fog, lighting), and the scene stamps you saved
- All tokens placed on maps
- Custom creatures and their stat blocks
- Token templates
- Adventures: their scenes, texts, notes, objectives and challenges, on the maps of the archive
- All associated asset files (map images, token images) that you can open yourself. A picture that has been deleted, or that someone uploaded to their own library and who has since left the campaign, is left out: the map or token that used it arrives without a picture, with everything else intact. Such a map shows "This map has no picture" until you choose one in **Edit Map**; a token without one is drawn as a plain marker until you choose one in **Edit Token**
- Campaign settings (name, description, game system, vibe settings, spirit layer)
- With **Include audio assets** ticked, the sound files the atmosphere uses, so each period and the ambient track play again in the imported campaign. Without it, the imported campaign's periods and ambient sound have no track, the import window says which, and you can choose new ones in the Atmosphere panel

**What's NOT included:**
- Character sheets (player privacy)
- Chat history
- Session records
- A fight under way: the initiative order, whose turn it is, and the spells and areas that last with it. End the fight first, or start it again in the imported campaign; a full backup of the server does keep it
- SRD creatures (they're re-imported on the target instance)
- User accounts or membership data

### Importing a Campaign

1. From the **Dashboard**, click the **Import** button (next to Create Campaign)
2. Drop a `.cozyvtt` archive on the window, or click the drop area (or press Enter on it) to choose one
3. Review the preview: map count, creature count, token templates, asset count, and total size. The window reads these from the archive on your computer, so nothing is uploaded until you import
4. Optionally rename the campaign and toggle whether to import tokens
5. Click **Import Campaign**
6. Once complete, click **Open Campaign** to jump in

While **Importing campaign...** is showing, the window cannot be closed: Escape, a click outside it and the X do nothing, so you always see how the import ended. The window can be closed again once it says the import is complete or has failed.

An archive can be up to **500 MB**. Anyone with an account can import one, players included, and becomes the new campaign's DM. Each person can import 20 campaigns an hour, one at a time. If the import window says the archive is larger than the server accepts, the web proxy in front of the server has a lower size limit than CozyVTT's; whoever runs the server can raise it as the deployment guide describes.

The imported campaign is created fresh with new IDs — it does not interfere with any existing campaigns. You become the DM automatically.

**What comes back as it was, what is shortened, and what is left out.** Everything in the archive is held to what CozyVTT itself can store, so whatever arrives can be opened, edited and saved again. When the import finishes, its window lists anything it had to change under **Changed to fit**, and anything it could not bring in under **Left out**, each with the reason. The map count it shows is the maps it made.

- **Kept as it was:** everything a campaign made in CozyVTT holds, up to the limits the app itself has: maps up to 500 by 500 squares with any grid size from 10 to 500, up to 1,000 tokens, 5,000 walls and doors and 200 lights on each map, and their fog. The Map Library lists the maps in the order the original did, and the campaign opens on the oldest.
- **Refused as a whole:** an archive of more than 1,000 files (one for each map and each picture or sound file), or with more than 10 MB of creatures, of token templates or of one map's data. Nothing is imported. Exporting checks the same limits and says when a campaign is over them, so a campaign that exports can be imported again.
- **Creatures and token templates past 2,000:** an archive carries up to 2,000 of each. Any after the first 2,000 are left out and listed under **Left out** as one line. Exporting a campaign with more than 2,000 custom creatures or token templates says so instead of saving an archive.
- **Shortened:** a map name over 200 characters, a token name over 200 characters, token notes over 5,000 characters, and text or lists in a stat block longer than the creature editor allows (an action's description over 5,000 characters, say, or more than 50 actions). Older versions of CozyVTT stored some of these at any length, and an imported creature that kept them could not be placed on a map or saved.
- **Game system:** a campaign or creature whose game system this server does not know, from a hand-edited archive for example, is imported with none.
- **Moved:** a token that is not on a whole square, or that hangs off the edge of its map, is put on the nearest whole square inside it.
- **Left out on its own:** a token that CozyVTT cannot store (one with no position, for example), and any tokens past the first 1,000 on a map. The rest of the map is imported. A stat block that cannot be stored even when shortened is left off its token or template, which are kept; a creature, which needs one, is left out.
- **Walls, doors and lights left behind:** a wall, door or light that CozyVTT cannot store, one more than 500 squares outside its map, and any past the first 5,000 walls and doors or the first 200 lights on a map are not imported. The rest of the map is. The window lists these under **Changed to fit**, as a note on the map they belonged to, and not under **Left out**.
- **Left out whole:** a map larger than the map limits (more than 500 squares on a side, a grid size outside 10 to 500, or more than 100 feet per square). Make the map smaller on the server it came from, export again and import that.
- **Files built too deeply:** a data file built far more deeply than any export writes, as a damaged or hand-made file can be, costs only what it holds. For a map, that map is left out; the creatures file leaves out every creature, and the token templates file every template, each listed under **Left out**. In the campaign's own files (its settings and the lists of what the archive holds) it stops the import, with a message naming the file.
- **Pictures and sound** that are missing from the archive, larger than an upload of their kind may be, or not a format the upload window accepts, are left out, and whatever used them arrives without them. So is a picture over the size and frame limits an upload has (see [Asset Types](USER_GUIDE.md#asset-types) in the User Guide), with the limit it is over as the reason.

An import either brings in the whole campaign or nothing at all. If it stops part-way, because the archive turns out to be damaged or the server runs into a problem of its own, no half-made campaign is left in your list and none of its pictures are left on the server. The window says what went wrong; when the problem was the server's, it says so and whoever runs the server can find the details in its log. Try again once that is sorted out.

### Security Notes

Imported archives are validated at multiple levels:
- File paths are sanitized to prevent directory traversal
- Each file inside the archive is unpacked a piece at a time and stopped as soon as it passes its limit, so a small archive that would unpack to gigabytes (a "zip bomb") is refused without harm. The limits are 10 MB for each of the campaign's data files, the upload limit of its kind for each picture or sound file (50 MB for a map picture unless your server's admin has changed it), and 500 MB for the whole archive. A picture or sound file over its limit is left out of the import; anything else over a limit stops the import with a message saying which
- An archive listing more than 1,000 files is refused before it is opened
- Each picture and sound file must be, by its content, a format the upload window accepts for its kind (a map picture is PNG, JPEG or WebP; a token picture PNG, JPEG, WebP or GIF; a sound file MP3, Ogg or WAV), and is stored as what it really is, whatever the archive calls it. Anything else is left out of the import
- All JSON data is validated against strict schemas with size limits, the same ones the app applies when you make or edit a map, token, creature or template. Data built more than 32 levels deep, far deeper than any export writes, leaves out the map holding it, or every creature or every template when it is in their file, and stops the import when it is in the campaign's own files
- New UUIDs are generated for all entities — nothing from the archive can reference existing data

---

## Managing Your Players

### Preparing Character Sheets Before Players Join

If your players are new to the system — or haven't accepted the invite yet — you can build sheets for them in advance and let them pick one up when they arrive.

Open **Character Templates** from the dashboard and click **New Template**, or build a character normally and use **Save as Template** in the editor. Either way the result is visible to everyone on your instance, and a player copies it with one click: they get a character of their own, fully theirs to edit, and your template is unchanged.

This is worth doing for a one-shot or a new group. Rather than talking four people through character creation at the table, publish four templates beforehand and let each player take one and rename it.

Templates are per game system, so a D&D 5e template is only useful to a D&D 5e character. See [Character Templates](USER_GUIDE.md#character-templates) in the user guide for the full details, including why a template's image has to be a global asset.

### Viewing the Roster

The Campaign Roster in the left sidebar gives you a real-time view of all players and their characters. During a session, you can see who's connected.

### Removing a Player

To remove a player from your campaign, open the **Members** tab of **Campaign Settings**, click the remove button (a person with a minus sign) beside them, and confirm with **Remove**.

**It takes effect at once**, even if they are in the session at that moment.
They stop being able to chat, roll or move anything, and stop seeing what the
rest of the table is doing, without waiting for them to close the page. Their
page says "You were removed from this campaign." and takes them to their
dashboard. Deleting a campaign does the same for everyone at its table, with
"This campaign was deleted."

**Their characters leave with them.** Each of their characters is taken out of
the campaign: it stays theirs, but you and the other players can no longer open
or edit its sheet, and nothing they change on it reaches your table except its
picture. A token on the map that was bound to one of those characters stays
where it is, still shows the character's picture, and follows it if they change it.

**Their personal notes and saved rolls stay theirs.** Nothing they wrote in the
**Notes** tab or saved under **Saved** is deleted. They can still read it, and
download it, from their dashboard, and it is back in the campaign if you invite
them again. You still cannot see any of it. If you delete the campaign, their
notes and saved rolls for it are deleted with it, along with everyone else's.

Two people cannot be removed: whoever is currently the DM, and whoever owns the
campaign. If you were handed the DM seat by the owner, they stay at the table as
a player and you cannot remove them. Hand the seat back if you want to step away
(see [Handing the game to someone else](#handing-the-game-to-someone-else)).

### Call of Cthulhu: Keeper's Notes

An investigator's sheet has a **Keeper's Notes** box, on the **Backstory** tab of the sheet's editor, for you alone. Open it with **Edit Character Sheet** from the roster's right-click menu; the box says "Only you, as the Keeper, can see or change these." Only the DM of the campaign the investigator is in sees or changes the notes. The investigator's player and the rest of the table are never sent them, and a save by anyone else leaves them as they are.

The notes stay with your campaign. If the investigator is moved into another campaign, brought into one when its owner accepts an invitation, or copied, the notes are left behind, and an investigator in no campaign shows them to nobody. **Save as Template** leaves them behind too, since everyone on the instance can read a template, even when you are the one saving it. Notes written before version 1.5.2, including any a player typed into the box, are shown to the Keeper only.

### Character Assignment

Players assign their own characters to your campaign when they accept an invitation. If a player needs to swap characters (e.g., death, retirement, trying a new one), they can reassign from their Characters page, or you can coordinate with them.

### The Rules of Play

The **Rules of play** button (the scales icon beside the book) opens the rules the VTT resolves by, for you and for every player: the "Playing the Game" chapter and the "Rules Glossary" of the System Reference Document 5.2.1, in the document's own words, with a search. It is offered in a campaign set to D&D 5e or to no system. It is the open reference document only; a rulebook of your own goes in the campaign's documents.

### Sharing Rulebooks and Handouts

The **Campaign documents** button (the book icon to the right of the DM toolbar) opens the documents shared with this campaign. Every member sees it; what the DM sees in addition is the means to change it.

**Three ways to put a document in front of the table:**

- **Share existing** — pick one of your own documents, or a global one, from the list. It stays yours; sharing does not copy it, and if you edit it later the table reads the new version. Documents other people have shared with campaigns you play in are not on this list: reading one there does not make it yours to pass on.
- **Upload** — upload a PDF, text or Markdown file straight into the campaign. It belongs to the campaign from the start, so members can read it at once with no share step.
- **Write** — write a text or Markdown document on the spot, for a handout or the session's notes. Same as Upload: the campaign's own, readable immediately.

**Stop sharing** removes a shared document from the campaign and leaves the document itself untouched. The campaign's own documents (uploaded or written from here) have no share to remove. The bin button beside one deletes it, for everyone and for good, after asking; if something still uses the document, a second window says where and removes it only if you choose **Delete anyway**. It is also how to remove a document whose uploader has since deleted their account; such a document is listed as shared by "a deleted account".

A player sees the shared list and can read and open everything on it, and nothing else. They cannot share, unshare, or edit a document that is not theirs, and the server refuses those regardless of what the page offers. **Edit** shows in the reader only for someone who can edit that document: who can is who can delete it (see [Editing](USER_GUIDE.md#editing) in the user guide).

As the DM you can edit any of the campaign's own documents, whoever wrote them, for example a co-DM who has since left. A DM who hands the seat on and leaves the campaign can no longer edit the documents they wrote there. A document shared in from someone's own library stays theirs to edit.

**Keeping notes current.** Text and Markdown documents can be edited in place: open one and press **Edit**. This is the natural home for a running session log or a set of house rules that change as the campaign goes on, since the table always reads the latest text and you never re-upload. See [Documents](USER_GUIDE.md#documents) in the user guide for formats, sizes and what is and is not allowed.

---

## Running a Session

### Measuring and Area Templates

Two tools in the map toolbar help you work out what a spell or a move actually reaches. Both draw on your screen only — they aren't saved to the map, and nobody else sees what you're measuring.

**Your players have both tools too**, working the same way on their own screens, so a player can check their own spell's reach without asking you to measure it for them. The one difference is the ruler, below.

**Ruler** (the ruler icon) — click a start point, then move the cursor to measure the distance between two squares in feet, using the map's own scale and its diagonal rule. For a player there's nothing to click: their ruler always measures from their own token.

**AoE Shape** (the lightning icon) — overlays a spell area on the map. Pick **Circle**, **Cone**, **Line** or **Cube**, set the size in feet (or use a preset), and move the cursor to position it. Click the map to pin the shape in place; with a shape pinned, moving the cursor aims cone and line templates. Press **Esc** to drop the placement, and again to put the tool away.

**Aiming a cone or line.** Click the square the effect comes from — usually the caster's token — and that square becomes the pivot. Moving the cursor then swings the shape around it, and the point it starts from slides around that square's edge to follow: straight out the middle of an edge when you aim along a row or column, out the corner when you aim diagonally. It always leaves on the side you're aiming at, so the shape sweeps *around* the token rather than back through it. The pivot stays put however far you swing, so you can keep turning until you've found what the attack actually catches.

**Placing something away from the caster.** Some effects aren't measured from anyone — a wall of fire is a line you drop wherever you like within range. **Alt+click** places the shape freely: it ignores the grid and pins the origin exactly where you clicked, and the shape then turns about that point.

Otherwise templates snap to your map's grid, so a shape covers whole squares rather than straddling them:

- **Cube** — always axis-aligned, covering exactly the squares it should. A 10 ft cube on a 5 ft grid covers 2×2 squares; a 15 ft cube covers 3×3. It doesn't rotate, because a tilted square can't line up with a square grid
- **Line** — starts at the edge of the square you pinned and is centred across its width, so a 20 ft × 5 ft line laid along a row or column covers exactly 4×1 squares. Widths that come to an *even* number of squares (10 ft on a 5 ft grid) sit half a square into the rows either side, because the line is centred on the square you pinned rather than on the line between two squares — Alt+click if you need one placed exactly
- **Cone** — its point sits on the edge of the square you pinned, so the cone leaves that square evenly. Its shape follows your campaign's system: in D&D 5e it is as wide at its far end as it is long, and in Pathfinder 2e it is a quarter circle. The spreading edges are at an angle, so they'll still cut across squares — that's the shape, not a bug. Judge affected squares by how much of each is covered, as you would at the table
- **Circle** — centred on the square under the cursor

> Sizes use the map's **feet per square** setting (**Grid Scale** in Edit Map), which defaults to 5 ft. If your templates look twice or half the size you expect, check that value first.

### Starting a Session

When your players are ready, click **Start Session** in the right sidebar's **Session** tab. This:

- Changes the campaign status to **Live** (green indicator in the header)
- Lets players move their tokens again if the last session had ended (a paused session is continued with **Resume Session**, below)
- Logs a system message in chat announcing the session has started
- Starts the timer beside the session number, which counts from the start, breaks included

**Start Session** is there only while no session is running or paused: a paused session is resumed or ended first, so each session has one start and one end.

*GIF pending — Starting a session and seeing the status change.*

### Pausing a Session

Need a break? Click **Pause Session**. This:

- Changes the campaign status to **Paused**
- Disables token movement for players
- Shows players a banner above the map: *Session is paused. Token movement is disabled, and rolls from the Dice tab stay on your own screen.*

*Screenshot pending — Paused session indicator from player view.*

Click **Resume Session** when you're ready to continue. The same session carries on, and its timer still counts from when it started. Anything you change on the map during the break, such as tokens you hide, move or add, or a map you switch to, stays as you left it: the snapshot pausing takes is a record of where the break began, not something the app puts back.

### Ending a Session

Click **End Session** when the adventure is done for the night. The campaign becomes **Inactive**, so players cannot move tokens until you start the next session. Nothing needs saving: token positions, fog, walls, lights, chat and the dice history are stored as you play, and a snapshot of the current map's tokens, the vibe and the spirit layer is kept with the session record as a note of where the night ended; nothing is ever restored from it. An initiative order is not part of that; it lasts only while the server is running, so end combat before you finish if you want a clean slate.

Untick **Save game state** in the dialog to take no new snapshot. If you paused during the session, the snapshot taken then stays with the record. An ended session cannot be resumed; the next game is a new session.

The dialog also offers a **Session Notes** box. Whatever you write there is kept with that session and shown to **everyone in the campaign** under **Session → Past Sessions**, newest first, with the date and how long you played. It is the recap your players read before the next game, so write it for them rather than as a private reminder — there is nowhere here that hides notes from the table.

Leaving it blank is fine; the session still appears in the list, marked as having no notes.

*Screenshot pending — End session confirmation dialog.*

### Editing or clearing a past session's notes

Under **Session → Past Sessions**, each entry has a **pencil** button that only
you can see. Click it to rewrite that session's notes, then the **tick** to save
or the **cross** to cancel.

**To delete a recap entirely, clear the box and save.** The entry stays in the
list — it is a record that the session happened — but it goes back to reading
"No notes were written."

This exists for a specific reason. CozyVTT saved session notes long before
anything displayed them, so the first time you open Past Sessions you may find
recaps going back months that nobody has ever seen — including any you wrote as
private reminders to yourself, back when nothing showed them to anyone. Read
through them and clear anything you would rather the table did not see.

Notes are limited to 2,000 characters, the same as the box in the end-session
dialog.

### The Chat Panel (DM View)

As the DM, chat works the same as it does for players — type and hit Enter to send. Dice have their own **Dice** tab, where anyone can tick **Secret Roll** before rolling. A secret roll of yours is seen by you alone: players receive nothing, not even a notice that you rolled. A player's secret roll is hidden from the other players and shown to you, marked as secret.

This is perfect for behind-the-screen perception checks, wandering monster rolls, and dramatic reveals.

*Screenshot pending — Secret dice roll option.*

### The Vibe Tracker

The **Vibe Tracker**, in the **Session** tab of the right sidebar, sets the time of day for the scene. A new campaign has four periods, dawn, day, dusk and night; click one to switch. Each period tints the whole map for everyone with its own colour filter, fading over a few seconds, and its name shows in the header. The gear beside the tracker opens the period editor, where you can rename periods, add or remove them, and set each one's colour and filter with sliders. Each period can also carry an **audio track**, picked from the same set the Atmosphere panel plays: switching to that period starts the track looping for everyone at the table, and switching to a period without one silences the table. Saving the period editor updates everyone's tracker at once. Edit the period in force and its new colour applies straight away, and a new track for it starts playing. Rename or delete the period in force and the vibe ends for everyone: the tint fades and its track stops, though a track you put on from the Atmosphere panel keeps playing. Pick a period to set the vibe again. Changing only the capitals of a name, such as dawn to Dawn, keeps that period in force. If the tracker has been switched off for the campaign, the panel says so in place of the periods, and saving the period editor turns it back on.

Switching the period as the story moves on, from a bright afternoon to a cold night on the road, sets the mood before you say a word.

*GIF pending — DM changing the vibe and player view updating.*

---

## Adventures

An **adventure** is a row of scenes you run one after the other. A scene is one of your maps with the monsters on it, a text to read aloud, your notes, objectives and challenges. Open them with the **Adventures** button (the bookmarked book) in the header. Only the DM sees it.

### From an empty campaign to playing in five steps

*The Quiet Bell* comes with the VTT: four scenes for four characters of level 3, for one or two evenings, with SRD creatures only.

1. **Create a D&D 5e campaign and open it.** While it has no map, a bar offers **Add the sample adventure**. Press it. (Later, the same button is in the **Adventures** panel.) It brings four maps, their monsters and four ready characters.
2. **Invite your players.** Each player with no character in the campaign is offered the ready ones and presses **Play** on one, or makes their own. With fewer than four players, press **Take** beside a character left over, under **The party** in the panel, and play it yourself.
3. **Start the session** (the **Session** tab), so that players can move.
4. **Go to the first scene.** In **Adventures**, open the scene and read **Your notes**, then press **Go**. The table's map changes, the party stands on its entry squares, and the text to read is on the players' screens.
5. **Start the fight here**, on the open scene. The hostile creatures and the party are in the **Initiative** tab. Press **Roll initiative for … creatures**, let the players roll theirs, and press **Start Combat**.

When the fight is over, tick the objectives reached, give a rest if the notes suggest one, and press **Go** on the next scene.

Two things to know about this adventure. The third scene, *The Drowned Chapel*, has fog of war with only the yard uncovered: when the party opens a door, switch to the **Top-down view**, open the **Fog of War** panel, press **Reveal** and draw a box over the room (see [Revealing and Hiding](#revealing-and-hiding)). And the ready characters follow your campaign's character rules. With two classes at once (gestalt, which a new campaign has on) a party is stronger than the fights were measured for, so add a creature or two if they win too easily; the fights are within the reference document's budget for four characters of level 3 with one class each.

### Running a scene

- **Go** brings the table to a scene. The party's tokens are placed on the scene's entry squares in the order you marked them; a character whose square is taken, or impassable, stands on the nearest free one, and one with no token yet is given one. Hidden creatures stay hidden. **Show the players the text to read when we go to a scene**, at the top, decides whether the text appears by itself.
- **Going back** to a scene finds it as you left it: the creatures where they stood, with the hit points they had, the doors, the fog, the ticks, and the party where it was.
- **During a fight**, **Go** asks first, because leaving ends the fight and empties the tracker. Hit points are kept.
- **Take off the screens** and **Show the players** hide and show the text. A player can fold it away; the open objectives stay behind a small button.
- **Objectives** are ticked by you. Players see the ones that are not **Secret**, for the scene on the table only.
- **Challenges** are checks and saving throws with a DC. Press a name, or **Everyone**: the player's screen asks "The DM asks Hedda for a Wisdom (Perception) check" with **Roll** and **Not now**, and the result comes back beside the challenge and in the dice log. The DC is not shown in the question, but the logged result names it. A character you play yourself rolls at once. If a player does not answer within the time a reaction has, the panel offers to roll for them. Going to another scene, or another map, closes a question still open: the player's screen says that the roll is no longer asked for.
- **On the map** lists the scene's creatures; an eye crossed out marks a hidden one, and a line through the name one that is down. Show a hidden creature with **Reveal to Players** in its token's menu.
- **The party** lists the campaign's characters. The ticked ones travel from scene to scene; your own start unticked, except a ready character you take. **Bring the party here** appears when somebody is missing.
- **Long Rest for the party** gives everyone who travels a Long Rest, outside a fight. A dead character gets none this way. A **Short Rest** has choices, so each player takes it from the menu of their character in the roster (right click, or the button with three dots).

### Preparing your own

Write a name under **Name of a new adventure** and press **Create**, then **Add a scene**. (With an adventure open, the arrow beside its name leads back to the list.)

- **Map**: any map of the campaign. Tick **Use a copy** if you want to keep the original as it is, since playing a scene changes its map.
- **The monsters are the tokens on that map.** Place them there with the Creature Library and hide the ones that lie in wait, before you play.
- **Where the party arrives**: press squares on the small map to mark them, in the order the party fills them. With none marked, the party arrives in the middle.
- Then the text to read aloud, your notes, the objectives and the challenges. Nothing is stored until **Save the scene**.

The arrows on an open scene move it up or down. Deleting a scene or an adventure keeps its maps in the Map Library.

### Sharing an adventure

**Export to a file** saves the adventure as one `.json` file, and **Import from a file** in another campaign brings it back as a new adventure with maps of its own. The file holds the scenes and their maps: size, ground, heights, scenery, walls, doors, lights, fog and the creatures, with their names, figures, notes, stat blocks and whether they are hidden. A creature of the reference document is linked to the one of the same name in the other campaign's library.

It does **not** hold pictures (a map drawn over a picture arrives with its size and walls but without the picture, and a token as a drawn figure or a plain marker), the characters' tokens, or what happened in play: creatures come back at full hit points and no objective is ticked. Their positions and the doors are as they stand when you export, so export before you play.

A file can be up to 4 MB, with at most 30 scenes. It is checked in full before anything is added: a file with an unknown field, a creature outside its map or a number out of range is refused with the reason, and nothing is imported. A campaign can hold 50 adventures. **Export Campaign** carries the adventures too, with their scenes on the campaign's own maps.

### What stays with the table

The server does not decide when an objective is reached, what a failed challenge costs, when a fight is won (press **End Combat**), or how long a rest takes in the story. It does not open the fog by itself when a door opens, and treasure in the notes is yours to hand out.

---

## Combat and Initiative

### Starting the Initiative Tracker

The **Initiative** tab in the right sidebar is always there, for you and your players. Add the combatants (below), roll or set their initiative, then click **Start Combat**: round one begins with the first combatant in the order. Players see each combatant in their own tracker as you add it, apart from creatures you have hidden, ones on a map you have not switched to, and ones on the other plane from the player (see [The Spirit Layer](#the-spirit-layer)).

*Screenshot pending — Initiative tracker with active combat.*

### Adding Combatants

Combatants are the tokens already on your map — you don't type names in by hand. There are two ways to add one:

- Click **Add Combatant** in the Initiative tab and pick a token from the list. It lists only tokens players can see, so add a hidden creature the second way.
- Right-click a token on the map and choose **Add to Initiative**.

Each combatant shows its token's name, portrait and HP, and follows the token: change any of them on the token and every tracker updates. A player sees a creature's HP there only when its **Show HP bar** is on or they control the token (a character's token carries no HP of its own, so a player's own hit points stay on the sheet and roster card), and never sees a hidden creature listed at all, nor one standing on a map you have not switched to, nor one on the other plane from them, so an ambusher you add to the order before revealing it stays your secret; rolling its initiative shows in your Dice panel alone. The same goes for a creature out of that player's sight, in the dark, behind a wall or under fog: each player's order lists the creatures on their own map, and one joins it or leaves it as they come to see it or lose sight of it. While such a creature acts, it is nobody's turn on that player's screen. The players' characters, and whatever a player controls, are listed for everyone wherever they stand. A combatant joins with its token's details but **not an initiative value** — a combatant joins the order showing **—** until something rolls for it. Joining the fight and having a place in it are separate steps, so a token added to tonight's fight never arrives carrying last week's result. Set a value by clicking the dash beside a combatant, or use the dice button on the row to roll one.

**Players can roll their own.** Once you've added a player's token, a dice button appears for them too — but only on their own row, and only for a token they control. They can also right-click their token on the map and pick **Roll Initiative** from the **Roll...** menu. Either way it lands in your turn order and the roll shows in the **Dice** panel. They roll once, and only before you click **Start Combat**; a second roll is refused, and once combat has started the option is gone for them, so only you can change their initiative. Removing their token from the order and adding it again lets them roll again.

You keep everything else: only you decide who is in the fight, drag the order around, type a value in by hand, advance the turn, or end combat. You can still roll for any combatant, players included — useful when someone is away from the keyboard as the fight starts. A player who isn't in the tracker yet has nothing to roll: the option doesn't appear until you add them.

When more than one combatant has no roll yet, **Roll initiative for … creatures** under the list rolls for all of them at once, except those another member plays. Rolls of hidden creatures are secret, and stay in your dice log without a window for each.

**What gets rolled follows the game system**, worked out from the combatant's sheet or stat block rather than being a plain d20:

| System | Initiative |
|---|---|
| **D&D 5e** | `d20 +` Dexterity modifier, plus the sheet's **other bonus** box (Alert, Jack of All Trades, and so on) |
| **Pathfinder 2e** | `d20 +` the stat named by the sheet's **Uses:** dropdown — Perception by default, Stealth when someone is sneaking |
| **Call of Cthulhu 7e** | **No roll.** Investigators are ranked in DEX order, so the control reads **Set Initiative** and takes their DEX. Nothing appears in the dice log, because no dice were thrown |
| **NPCs** | A D&D 5e stat block rolls from its recorded Dexterity. A token with no sheet or stat block rolls a plain d20 |

Two things worth knowing. **Call of Cthulhu's readied firearms** act at DEX + 50 — that depends on the round rather than the investigator, so click the value and type it in when it applies. And **advantage on initiative** (a Sentinel Shield) isn't automatic; roll `2d20kh1` in the dice panel and enter the result.

Since values are saved on the token, you can always click a number and correct it, whatever produced it.

*GIF pending — Adding combatants and setting initiative order.*

### Managing Turn Order

Combatants are sorted by initiative automatically. You can drag and drop to reorder if there are ties or special circumstances.

To reorder from the keyboard:

1. Press **Tab** until the grip at the left of a combatant's row has the focus (a screen reader calls it **Move** and the combatant's name).
2. Press the **Up** or **Down** arrow key to move that combatant one place. The focus stays on the grip, so press again to move further; a screen reader says the new place, such as "Goblin moved to 3 of 5".

To change a value from the keyboard, Tab to the number, press **Enter**, type the new value and press **Enter** again (**Escape** leaves it as it was).

Click **Next Turn** to advance to the next combatant in the order.

**Dead monsters are passed over.** In a D&D 5e campaign, a creature with a stat block or plain token (not a character) at 0 hit points loses its turn: **Next Turn** and **End turn** go on to the next one, in a new round when that is due, and a fight starts with the first living creature. The turn bar tells you, and only you, **Dead, turn skipped**, with the creature's name: click it to give the creature its turn after all (it was only knocked out, or something still happens on its turn). **Next Turn** then goes back to the turn you interrupted, with what had been spent in it. What lasts until the skipped creature's next turn, or a number of its turns, runs out as if it had had one, but nothing else happens on it: no zone's save, no repeated save, no Recharge roll. A dead character (three failed death saves) is passed over the same way; one that is dying or Stable keeps its turn, the dying one to roll its death save, and so does a token with no hit points set, such as a marker for lair actions. If something should go off on initiative count of a dead creature, or its legendary or lair actions outlive it, that is yours to run. A living creature's Legendary Actions come back at its own turn as always, and when everyone in the order is dead nobody is skipped.

The active combatant is highlighted in two places, for everyone at the table:

- **In the tracker** — the row is tinted and marked with *"[Name]'s turn"*.
- **At 0 hit points** — a character is marked **Dying**, **Stable** or **Dead** by the death saves on its sheet, in the tracker and on its roster card; any other creature at 0 is **Dead**. Healing a character above 0 clears its death saves.
- **On the map** — a pulsing gold ring is drawn around the acting token. This is the quickest way to tell which of five identical goblins is up.

The ring uses a gold band edged in black so it stays visible over any map image, light or dark. It follows the normal visibility rules: if a token is hidden from players or sitting in unexplored fog, players see no ring — so an ambusher waiting in the dark stays secret even when their turn comes around. You'll still see the ring on your own screen.

Players who have the operating system's *reduce motion* setting turned on get the same ring without the pulse.

### Finding a Combatant on the Map

Turn order and map don't always line up in your head — especially with a row of identical monsters. Hover to connect the two:

- **Hover a row in the tracker** → that token lights up on the map: a thin white ring and a slight brightening. It's quieter than the gold turn ring, and a token can show both at once.
- **Hover a token on the map** → its row in the tracker tints to match.

This works for players too, and it's read-only — hovering never selects, moves or changes anything. Like the turn ring, it respects visibility: hovering the row of a hidden or fogged creature lights it up on your screen but not on your players'.

### A Combatant's Sheet and Rolls

You can roll for a combatant, or look something up on their sheet, straight from the tracker, without finding their token on the map ([#90](https://github.com/CheekyChinchilla/CozyVTT/issues/90)):

- **Right-click a combatant's row** for the same sheet and roll choices as right-clicking their token on the map: **View Character Sheet** for a player's character, and **Roll...**, which opens the character's rolls or, for a creature, the rolls from its stat block.
- **Double-click a player character's row** to open their sheet at once. Double-clicking a creature does nothing.
- **From the keyboard**, press **Tab** until the combatant's name has the focus and press **Enter** to open the same menu.

This works for combatants on the map you are showing. One whose token is on another map offers nothing until you switch to that map. Players get the same menu: any character's sheet, and rolls for their own character.

### Pinging a Location

Put the cursor where you mean and press **Tab**. A dot with radiating rings appears there for everyone, in your colour with your name beside it — far quicker than describing a spot out loud.

- The cursor has to be over the map; Tab does nothing over the sidebar or chat.
- Tab still behaves normally when you're typing or navigating with the keyboard, so it won't interfere with the rest of the interface.
- Everyone can ping, and each person's colour is assigned automatically and stays consistent.
- Pings are drawn above dynamic lighting on purpose, so you can point into an unlit area and players will still see the mark — pointing at somewhere dark is exactly when you need it. Note this means a ping does **not** respect fog: it marks a spot, so don't use it to gesture at something your players aren't meant to know about yet.
- Rapid repeat pings are rate-limited server-side and quietly dropped.

### Updating HP

Change a creature's hit points on its token, in **Edit Token** or the quick editor, and the tracker follows: everyone who is allowed to see that creature's HP sees the new value at once. The same goes for its name and portrait, and for hiding it, which takes it out of the players' trackers until you reveal it again.

### Removing Combatants

Click the remove button next to any combatant to pull them from the tracker (when they flee, are defeated, or the situation changes).

### Ending Combat

Click **End combat** (the circled ✕ beside **Next Turn**) and confirm with **End Combat**. The order is cleared for everyone; the initiative values stay on the tokens, and the next fight starts from an empty order as you add combatants to it.

---

### The turn bar

Once combat has started, a bar under the map shows the turn of whoever is acting, by the D&D rules: the **movement** it has left, its **action**, its **bonus action** and its **reaction**. Everyone at the table sees it. You can change it for any combatant; a player can for a token they control.

- **Movement** starts at the token's speed and goes down as the token is moved in the tactical view, by the feet the move cost. A token with no speed just shows the feet it has moved. Moves made in the top-down view are not counted.
- **Action** is a list of the actions every creature has. Choosing one records it; **Dash** also adds the token's speed to its movement for the turn, and the reach on the map grows with it. **Dodge** marks the token as **Dodging** in the tracker until its next turn starts: attack rolls the VTT makes against it have Disadvantage (the roll's log line says why) and its Dexterity saving throws have Advantage, unless it is Incapacitated, its Speed is 0, or it cannot see the attacker. **Disengage** means the token's movement offers no Opportunity Attacks this turn.
- **Class features with uses.** For a D&D 5e character the turn bar counts Second Wind, Action Surge and Rage from its class table and level. Second Wind and Action Surge are applied by the server (the healing roll is logged; Action Surge gives the action back once a turn). **Finish short rest** in the roster's character menu gives back what a Short Rest does; **Long rest** gives everything back. Rage is applied too: Resistance to Bludgeoning, Piercing and Slashing, Rage Damage on Strength attacks, Advantage on Strength checks and saves, no spells, shown as **Raging** in the tracker; it lasts to the end of the barbarian's next turn, kept going by its attacks, and can be ended from the bar. Heavy armor is not checked.
- **More features with uses.** The bar and `combat.actions` also count Bardic Inspiration (Charisma modifier, at least 1; back on a Short Rest from Bard 5), Channel Divinity (Cleric 2, Paladin 3; the larger for a gestalt of both), Wild Shape, Focus Points, Sorcery Points (a Long Rest; Sorcerous Restoration is chosen as a Short Rest ends, see Sorcerer features below) and Favored Enemy. The server spends the use, and the Bonus Action for Bardic Inspiration and Wild Shape; what the feature does (Flurry of Blows, and the rest not named elsewhere) is applied by the table. Bardic Inspiration goes to a creature the Bard picks within 60 feet and is kept on its token for an hour; the server asks that creature's controller after a failed attack roll, save or check whether to add the die. A Bardic die given outside the server (a player's own NPC, a hand-rolled check) is yours to apply.
- **Lay on Hands.** A Paladin's pool (5 × Paladin level) is kept on the sheet. The server checks the touch (within 5 feet, or the paladin itself), heals a character's sheet or a creature's token by no more than it is missing (a character healed from 0 starts its death saves afresh), or spends 5 points to take Poisoned off the token, and spends the Bonus Action. Everything back on a Long Rest.
- **Help.** **Help against it** in the attack menu spends the helper's action (on its own turn; you may overrule) and marks a creature within 5 feet as **Distracted**: the next attack roll against it by a creature on the helper's side has Advantage, and the mark goes when it is used or the helper's next turn starts. Assisting an ability check is yours to apply. First aid is its own entry, below.
- **Ready.** A creature on its turn can ready one of its attacks against another, for a trigger written in the attack menu; the tracker shows the target as **Readied against**. Whoever controls the readier releases it from the turn bar when the trigger comes (you judge whether it did): the attack is made with the reaction. It lasts until the readier's next turn starts. A readied spell or move is yours to run.
- **Species traits.** From a sheet's species (its `race`, with a choice in parentheses such as "Dragonborn (Silver)" or "Tiefling (Chthonic)"): a character's new token gets its Darkvision as its sight radius unless you set one; Dwarven Resilience, Draconic Damage Resistance and the Fiendish Legacy resistance apply to damage; Halfling Luck rerolls a natural 1 on attack rolls, saves, checks and death saves; Orc Relentless Endurance leaves the character at 1 Hit Point once until a Long Rest (the log says so). Saves have Advantage by Gnomish Cunning (Intelligence, Wisdom and Charisma), and by Dwarven Resilience, Fey Ancestry and Brave when what a failure gives, or a success ends, is their condition (Poisoned, Charmed, Frightened); magic puts no Elf to sleep. The traits a player uses are below.
- **Species traits a player uses.** *Breath Weapon* (a Cone or a Line, chosen by which of the two actions is picked) and *Storm's Thunder*, *Cloud's Jaunt* and the other Giant Ancestry boons count their uses, back on a Long Rest. Fire's Burn, Frost's Chill and Hill's Tumble are asked after a hit that deals damage; Stone's Endurance and Storm's Thunder are asked of whoever takes an attack's damage, with the Reaction. *Large Form*, *Draconic Flight* and *Stonecunning* are in the attack menu under **Features and other actions**, last 10 minutes (the time runs on the clock outside a fight), and are ended from the menu; a Large Form needs the room for its size. *Adrenaline Rush* is on the turn bar. *Powerful Build* gives Advantage on the Athletics or Acrobatics check a Grappled Goliath makes. A Speed they change is counted in the turn bar and the reach. Yours: Stone's Endurance against damage that is not an attack's, and what a Dwarf's Tremorsense tells it.
- **Armor Class.** The builder sets a Barbarian's or Monk's Unarmored Defense on a new character, and the sheet editor's **From equipment** works the Armor Class out from equipped armor and Shield (the reference document's 13), Dexterity, Unarmored Defense and the Defense fighting style. Magic armor's bonus and heavy armor's Strength and Stealth notes are yours.
- **Evasion and Danger Sense.** A save the VTT resolves (`combat.save`, and a repeated save against a condition) reads the target sheet's features: Evasion turns a Dexterity save for half into none on a success and half on a failure; Danger Sense gives Advantage on Dexterity saves. Both are off while the creature is Incapacitated. A stat block's Evasion is yours to apply.
- **Reckless Attack.** A Barbarian declares it with the first attack roll of its turn (the server refuses it later in the turn). Until its next turn starts, its Strength attacks and every attack against it roll with Advantage, and the reasons say so. A stat block that attacks recklessly is yours to grant with **Roll with**.
- **Rests during a fight.** A player's Short Rest is refused while the initiative tracker is running. You may give any rest: the roster asks you to confirm it first.
- **Reading the log of a miss.** A miss says what was rolled, as in "miss with 9 (d20 4 + 5)", so the table can judge a bonus nobody counted.
- **Web and fire.** The 2d4 Fire damage of burning webs is not dealt by the cast, and the menu no longer promises it: when the webs burn, roll it and change the hit points yourself.
- **Uncanny Dodge.** Asked after the hit, as the rules have it: the attack waits while the Rogue's player chooses (30 seconds at most; no answer is no reaction). A token no player controls is asked of you. Taking it halves the damage and spends the reaction; the log says "(halved by Uncanny Dodge)". It is not offered against an attacker the Rogue cannot see.
- **Reaction spells (Shield, Counterspell, Hellish Rebuke, Feather Fall).** Asked through the same prompt of a creature with a character sheet that has the spell prepared, a slot for it and its reaction, and that can act, has Hit Points, is not raging and is in no Wild Shape form; the slot and the reaction are spent only on a yes. A token no player controls is asked of you. *Shield* is asked of the target once an attack roll hits and before any damage is shown, and only when +5 AC would turn that hit into a miss: by the book the player decides without knowing the total, but rolls are open in the log here, so a Shield that could not help is not offered. A yes decides the same roll again against AC + 5, deals nothing, and keeps the +5 until the caster's next turn starts (out of a fight it covers the triggering attack only). It comes before every other after-hit question (Cutting Words, Empowered Spell, Divine Smite, Uncanny Dodge, Deflect Attacks), and is asked again if the attacker turns a miss into a hit with Heroic Inspiration, Bardic Inspiration, Peerless Skill or Seeking Spell. A target that declined Shield is asked again when the attack stops hitting and then hits again (Cutting Words makes it a miss, then the attacker's Bardic Inspiration makes it a hit): by the rules that is a new hit, so it is offered once more if +5 would still change it and the slot and reaction are still there. It is not asked after the Boon of Combat Prowess turns a miss into a hit, which hits whatever the Armor Class (and can do so after a Shield made the roll miss). A creature Magic Missile is cast at is asked too, whatever the darts would deal: a yes, or a Shield already up, means it takes no damage from them. *Counterspell* is asked as a spell is cast from a sheet through an attack, a save or a healing spell (any spell with a Verbal, Somatic or Material component), of each creature on another side within 60 feet that sees the caster, one after the other, until one makes the spell dissipate: the caster rolls a Constitution save against the reactor's spell save DC, logged on its own line; on a failure the cast ends there, its action spent and its slot kept. *Hellish Rebuke* is asked once an attack or a save's damage is settled, with one option for each slot level left; the save and the Fire damage are logged on their own line, with their own undo step. *Feather Fall* is asked on a fall that would deal damage, of the faller and then of each creature on its side within 60 feet that sees it. Shield, Counterspell and Feather Fall take the lowest slot left, since a higher one adds nothing. A stat block casts them too (see the next bullet), and a spell from a stat block's Spellcasting can be countered. Left to you: Counterspell against a spell the VTT does not resolve, another Counterspell, or an ally's spell; Feather Fall for more than one faller; and a wait of up to 30 seconds per creature asked.
- **Spells and reaction spells of stat blocks.** A stat block's *Spellcasting* action ("At Will: …", "2/Day Each: …") is read into one action per spell the SRD 5.2.1 knows, at the version it writes (the Mage's "Fireball (level 4 version)" deals 9d6), with the "spell save DC" and "to hit with spell attacks" of that entry (no attack bonus written: the DC less 8), and listed in the attack menu with the uses left today; it takes no slot. A stat block that casts Shield, Counterspell, Hellish Rebuke or Feather Fall as a Reaction (the Mage's and Archmage's *Protective Magic (3/Day)*, the Lich's at will), or lists one in its Spellcasting, is asked through the same prompts as a character, of you or of the player who controls the token; the option says what it spends (`Shield (Protective Magic, 2 of 3/Day left)`, `Shield (Protective Magic, at will)`), and the save DC is its Spellcasting's. Protective Magic's uses are its own "(3/Day)", shared by both spells; they are not taken from the Spellcasting list. Any stat block entry named "(N/Day)" (Misty Step, Dominate Mind…) and each spell of a "N/Day" list is refused once its uses are gone. Uses spent are kept on the token (`dailyUses` in its metadata) and come back with `combat.undo`; a fresh token placed from the Creature Library starts with all of them, and a Long Rest gives them back (see the next bullet). A spell its stat block casts "requiring no spell components" (the Unicorn, the Couatl) cannot be countered; one with no Material component still can. When Counterspell makes a stat block's spell dissipate, its action is spent and its use a day is not, as a countered spell keeps its slot. Yours: the spells the VTT does not resolve (their text is listed), concentration and durations of what a stat block casts, and Spellcasting entries written in another form.
- **First aid.** In the menu of a creature with a character sheet that is at 0 Hit Points, neither Stable nor dead, and at the top of the attack menu on it: **Give first aid** is the helper's Help action, on its own turn in a fight and within 5 feet. The server rolls its Wisdom (Medicine) check against DC 10, with whatever bears on a check, and a success makes the creature Stable: no more death saves until it takes damage again. You can give it with any creature, on any turn. **Undo** takes it back. A creature without a character sheet is dead at 0, so there is nobody to help. Yours to apply: the Healer's Kit, whose text is not among the rules the VTT carries (to make a creature Stable with one, tick the three successes under **Death Saves** on its sheet), waking a knocked-out creature with first aid, and the 1 Hit Point a Stable creature regains after 1d4 hours.
- **A Long Rest for creatures.** Right-click a token with no character sheet (a creature from the Creature Library, or any token you made) and choose **Long Rest**, or click **Long Rest for all creatures on this map** at the top of the Token Manager's list of tokens: each gets its Hit Points back to its maximum, loses its Temporary Hit Points, gets back the uses a day of its stat block, and has its spent Recharge actions and Legendary Actions given back. The toast says what each got back. **Undo** in the turn bar takes it back. With the button for all of them, creatures at 0 Hit Points are left out, as they are dead; rest one from its own menu to bring it back. Characters rest from the roster as before; a token with a character sheet is refused here. Exhaustion and other conditions on a creature's token are yours to take off.
- **Divine Smite.** Asked of the Paladin's player after a melee hit, on their turn with the Bonus Action unspent, the slot levels left as the options and the question saying whether it was a Critical Hit. Taking one adds its Radiant dice (the target's stat block `creatureType` says whether it is a Fiend or Undead) and spends the slot and the Bonus Action. Searing Smite, Shining Smite and Ensnaring Strike are offered in the same question to a sheet that has them prepared (see **Spells made with a weapon**).
- **Deflect Attacks.** Asked the same way after a Bludgeoning, Piercing or Slashing hit: 1d10 + the Monk's Dexterity modifier + Monk level off the damage, spending the reaction; the log says "(N taken off by Deflect Attacks)". The Focus Point redirect is asked next when no damage is left (see **More Monk features**).
- **More Monk features.** Read from the features the sheet lists, by name. *Deflect Attacks, the redirect*: after a Deflect Attacks that leaves no damage, with a Focus Point left, the Monk's player is asked a second time; taking it spends the point and the attacker makes a Dexterity save (DC 8 + the Monk's Wisdom modifier + Proficiency Bonus) or takes two Martial Arts dice + the Monk's Dexterity modifier of the attack's damage type. The server only sends it back at the attacker, when the Monk can see it within 5 feet (60 feet for a ranged attack); another creature in range is yours to resolve. *Deflect Energy* (13) has Deflect Attacks asked after a hit of any damage type. *Open Hand Technique*: after a hit with a Flurry of Blows strike, the player is asked for Addle (the target is offered no Opportunity Attacks until its next turn starts; the tracker shows "Addled"), Push (a Strength save or pushed 15 feet straight away) or Topple (a Dexterity save or Prone). *Slow Fall*: asked when **Fall** would damage the Monk; its reaction takes five times its Monk level off, and it lands on its feet when nothing is left. *Wholeness of Body*: a counted feature (Wisdom modifier uses, at least 1, back on a Long Rest) that heals the Martial Arts die + Wisdom modifier as a Bonus Action. *Self-Restoration*: as the Monk's turn ends in the tracker, one of Charmed, Frightened or Poisoned comes off its token; with more than one its player is asked which, and the first goes if nobody answers (there is no roll, so nothing is logged). *Disciplined Survivor*: asked like Indomitable after a failed save in `combat.save`; a Focus Point rolls it again with the same bonus ("fails (6), Disciplined Survivor: saves (19)"). Its proficiency in every save is the sheet's saving throw bonuses. *Heightened Focus*: Flurry of Blows gives three strikes, and Patient Defense with a Focus Point gives two Martial Arts dice of Temporary Hit Points; moving a creature with Step of the Wind is yours. *Uncanny Metabolism* is asked as Initiative is rolled when Focus Points are spent, and *Perfect Focus* brings them back to 4 by itself when it is not used. *Empowered Strikes* adds the Unarmed Strike with Force damage to the menu. *Fleet Step* lets Step of the Wind follow another Bonus Action. *Superior Defense* (3 Focus Points, no action) resists everything but Force for a minute, and ends if the Monk is Incapacitated. *Quivering Palm* is asked after an Unarmed Strike hits: 4 Focus Points set the vibrations in one creature for as many days as the Monk's level, which only the Monk and you see on the token; the action to end them is then in its menu, a Constitution save or 10d12 Force damage, half on a success. Yours to run: saves the server rolls outside `combat.save` (Stunning Strike, repeated and concentration saves) for Disciplined Survivor.
- **Indomitable.** Asked of the Fighter's player after a failed save in `combat.save`; taking it rolls the save again with the Fighter level added (the damage and the other saves stay as rolled), and the log shows both rolls ("fails (6), Indomitable: saves (16)"). Saves you roll by hand, and concentration or repeated saves, are yours to reroll.
- **More of the Bard.** *Cutting Words* is read from the sheet's features (a Bard of level 3 or more with a use of Bardic Inspiration); *Countercharm*, *Font of Inspiration* and *Superior Inspiration* from the Bard level (7, 5, 18); *Peerless Skill* from the features at level 14. Cutting Words is asked after a hit in `combat.attack` and after a successful `combat.check` with a DC, of each such Bard in turn until one takes it: on another side than the roller, on its layer, able to act, its reaction unspent, within 60 feet, not Blinded, the roller neither Invisible nor hidden from the players, and in sight on a lit map. One attack raises at most two questions per such Bard, asked when the rules make each choice, and only one can be taken: first the attack roll, shown without the damage (the hit is decided again; not asked on a 20 on the d20), then, if nobody took that, the damage roll once it is all rolled (taken off the dice before Resistance, after everything the attacker adds). The log names the Bard and the number. Not asked: an ally's roll (subtract it by hand if the Bard wants that), damage of `combat.save` actions, and rolls made outside the VTT. Countercharm is asked in `combat.save` when the action applies Charmed or Frightened as far as the server can read it: a stat block's "Failure:" sentence naming the condition, a spell the server gives Charmed or Frightened for (Charm Person, Hypnotic Pattern, Fear…; see *Conditions from spells*) or whose description says the target "has the Charmed/Frightened condition", Turn Undead, a Paladin's Abjure Foes or a Berserker's Intimidating Presence; the Bard must be the creature or on its side within 30 feet. A save it rolls again after Indomitable shows as "Indomitable, then Countercharm". Effects the server does not roll a save for are yours. Superior Inspiration applies when `initiative.roll` rolls dice for the Bard's token, a DM's re-roll included.
- **Several features on one roll.** When more than one feature answers the same roll, each works on the roll as the one before left it, and the log line keeps what each did: a save rerolled with Indomitable, then given a Bardic Inspiration die, then turned by Stroke of Luck reads `fails (3), Indomitable: fails (24), Bardic Inspiration +4: fails (28), Stroke of Luck, the d20 becomes a 20: saves (45)`, and Empowered Spell stays named whatever came after it. A creature asked once per roll for its reaction is asked for no second one: a target that cast Shield against the attack is not asked about Uncanny Dodge, Deflect Attacks, Superior Hunter's Defense or Cutting Words on the same attack, and a Bard that took Countercharm for itself is not asked about Superior Hunter's Defense on that save. Countercharm is not asked for a creature an Aura of Courage or Devotion, or a raging Berserker's Mindless Rage, already keeps from every condition of an effect that deals it no damage (a stat block's effect, Abjure Foes, Intimidating Presence; a spell's other effects are not read, so it is still asked there). Peerless Skill and Tactical Mind spend their use only when the roll still succeeds once everything after them is done: a hit that Shield or Cutting Words turns back into a miss, or a check Cutting Words turns back into a failure, keeps the use. After Cutting Words turns a hit into a miss or a success into a failure, the roll has failed, and the roller is asked again about what answers a failed D20 Test and was not yet used on that roll: Bardic Inspiration, Stroke of Luck, Peerless Skill, Tactical Mind on a check (and Dark One's Own Luck on a check, which comes after Cutting Words anyway). Heroic Inspiration and Seeking Spell are not asked again: they reroll the d20 as it is rolled, before Cutting Words. Cutting Words itself is asked once per roll: if the roller's answer makes the roll succeed again, no Bard is asked a second time.
- **Tactical Mind.** Asked after a failed `combat.check` with a DC; taking it adds 1d10, and a use of Second Wind comes off the sheet only when the check then succeeds. Checks you roll by hand are yours.
- **A Fighter's always-on features.** Read from the sheet's features by name, in `combat.attack`, `combat.check`, `combat.deathSave`, the Initiative roll and the start of a turn. Improved Critical and Superior Critical widen the Critical Hit range to 19–20 and 18–20 for weapons and Unarmed Strikes (not spells); only a 20 hits whatever the Armor Class. Remarkable Athlete rolls Initiative as `2d20kh1` and gives Strength (Athletics) checks Advantage (said in the roll's reasons); after a Critical Hit half its Speed is added to its movement, with no Opportunity Attacks for those feet. Dueling adds 2 to the first damage line of a Melee weapon attack from the sheet that is not Two-Handed and not the Light weapon's extra attack, unless another weapon of the reference document is marked equipped in the inventory; the server cannot see hands, so a Versatile weapon held in two hands, or a spare weapon left equipped, is yours to correct. Studied Attacks leaves a mark after a missed attack roll in a fight: Advantage on that Fighter's next attack roll against the creature, gone once used or at the end of the Fighter's next turn. Survivor rolls death saves with Advantage, an 18 or 19 counting as a 20, and heals a Bloodied Champion above 0 Hit Points by 5 + its Constitution modifier as its turn starts in the tracker (logged as a roll). Heroic Warrior is resolved with Heroic Inspiration, below. *Tactical Shift*: Second Wind adds half the Speed to the turn's movement, and those feet provoke no Opportunity Attacks. *Tactical Master*: the attack menu offers Push, Sap or Slow in place of the mastery of a weapon the Fighter has mastered. The Protection and Interception fighting styles, which are not in the SRD, are yours to run.
- **Brutal Strike.** Asked with the attack (`brutal`: `forceful` or `hamstring`), once a turn, on a turn the Barbarian attacks recklessly, for a Strength attack. The roll forgoes Advantage and is refused with Disadvantage. The Advantage is given up whether or not the attack hits, as the rules have it; the extra damage and effect come only with a hit. A hit adds 1d10 (2d10 from Barbarian 17), and either pushes the target 15 ft or marks it Hamstrung (15 ft off its Speed until the Barbarian's next turn; the most recent one counts). A Forceful Blow adds half the Barbarian's Speed to its movement, with no Opportunity Attacks for those feet; that they go straight toward the target is yours to hold to. *Improved Brutal Strike* (level 13) adds the Staggering Blow (Disadvantage on the creature's next save, and no Opportunity Attacks) and the Sundering Blow (+5 to another creature's next attack roll against it), each until the Barbarian's next turn starts; at level 17 two different effects go with one hit, for 2d10.
- **More Barbarian features.** Read off the sheet's features by name. **Relentless Rage** is asked of the player when damage the server applies would drop a raging Barbarian to 0 without killing it outright: a Constitution save, DC 10 and 5 more per use (counted in the sheet's `featureUses`, cleared by any rest); a success sets its Hit Points to twice its Barbarian level, and the log line says which. No answer in 30 seconds is no save. **Extend Rage** is a Bonus Action; a save the Barbarian forces on its turn also keeps the Rage going. **Persistent Rage** keeps a Rage for 100 of its turns, and gives every use back as Initiative is rolled: its player is asked then, once until a Long Rest. **Primal Knowledge** and **Indomitable Might** apply to checks and saves the server rolls. A Rage ends when the Barbarian is Incapacitated. Instinctive Pounce adds half the Speed to the movement of the turn the Rage starts. **Feral Instinct** rolls Initiative with Advantage, as a Champion's Remarkable Athlete does.
- **Path of the Berserker.** **Frenzy** is added by the server to the first Strength-based hit of a reckless turn while raging. **Mindless Rage** ends Charmed and Frightened on entering a Rage and blocks them from effects the server resolves (the log says "is immune"); a condition you set by hand on the token is not stopped. **Retaliation** is asked after an attack or a save action from a creature within 5 feet has damaged the Berserker; a yes puts a Retaliation offer in the turn bar, made as one melee attack with the reaction, and it is gone when the turn passes. Damage you apply by hand does not ask. **Intimidating Presence** is a save action in the Berserker's attack menu: targets are picked (the server checks 30 feet, not line of sight), failures are Frightened with a save at the end of each of their turns; the 1 minute limit is yours to end early.
- **Cunning Strike.** Asked with the attack (`cunning`: `poison`, `trip` or `withdraw`). It takes effect only when the attack deals Sneak Attack, which then rolls 1d6 fewer. Poison and Trip roll the target's save against 8 + the Rogue's Dexterity modifier + Proficiency Bonus and apply Poisoned (with a repeated save) or Prone; Withdraw adds half the Rogue's Speed to its movement, and those feet provoke no Opportunity Attacks.
- **Improved Cunning Strike, Devious Strikes.** `cunning` may be two different effects with Improved Cunning Strike on the sheet; Devious Strikes adds Daze (2d6), Knock Out (6d6) and Obscure (3d6), each refused when the Sneak Attack has fewer dice than the effects cost. Knock Out applies Unconscious with a repeated Constitution save and takes it off when the creature next takes damage the server applies (in a fight; outside one, take it off yourself, as after the minute). Obscure applies Blinded until the end of the target's next turn. Daze is only a note: holding the creature to a move, an action or a Bonus Action on its next turn is yours.
- **Steady Aim.** `combat.feature` with `Steady Aim`, for a Rogue of level 3 on its own turn with its Bonus Action left and no movement recorded this turn. Its next attack roll this turn has Advantage, and the turn bar and the reach overlay give it a Speed of 0 until the turn ends. Like all movement, the 0 is shown, not enforced.
- **Reliable Talent.** Applied on `combat.check` when the sheet lists the feature and marks the skill proficient (or with Expertise): a d20 of 9 or lower counts as 10. The server makes no tool checks, so those are yours.
- **Elusive.** An attack roll against a creature whose sheet lists Elusive loses every source of Advantage, the one you grant with the attack included, unless the creature is Incapacitated. To overrule it, apply the result by hand.
- **Stroke of Luck.** A level 20 Rogue is asked after a missed attack roll (`combat.attack`), a failed check with a DC (`combat.check`) and a failed save in `combat.save`, after Bardic Inspiration if it holds a die. Taking it makes the d20 a 20, which on an attack is a Critical Hit, and spends the use (back on a Short or Long Rest). Death saves, concentration saves, and the saves the server rolls for a weapon mastery, a repeated condition, Stunning Strike or Cunning Strike are not asked about: apply it by hand there.
- **Thief.** Fast Hands: `combat.check` with `skill: 'sleightOfHand'` and `bonusAction: true` spends the Bonus Action; the Utilize or Magic action as a Bonus Action is the table's (tick the Bonus Action). Supreme Sneak's Stealth Attack is a Cunning Strike effect (`stealth`, 1d6) taken while the Rogue has the Invisible condition; the server never ends that condition on an attack, so whether the Thief stays hidden (it must end the turn behind Three-Quarters or Total Cover) is yours. Second-Story Work (Climb Speed, jumping with Dexterity), Use Magic Device and Thief's Reflexes (a second turn in the first round at Initiative minus 10: add the token to the order a second time, or run the extra turn by hand) are yours. Slippery Mind is the sheet's: its Wisdom and Charisma save bonuses are what the server rolls.
- **Stunning Strike.** Asked of the Monk's player after a hit with a Monk weapon or an Unarmed Strike, once a turn, with a Focus Point left. Taking it spends the point and rolls the target's Constitution save: Stunned until the start of the Monk's next turn on a failure, or a `stunning` mark (Speed halved in the tracker, Advantage on the next attack roll against it) until then on a success.
- **Aura of Protection.** Counted by the server on `combat.save`, on saves repeated against a condition, and on Stunning Strike and Cunning Strike saves: a Paladin on the creature's side (or the creature itself), on its layer, within 10 feet, not Incapacitated and above 0 Hit Points, adds its Charisma modifier (at least +1). Concentration saves, death saves and saves you roll by hand are yours to add it to.
- **A Paladin's other features.** *Sacred Weapon* is chosen with the attack (`sacredWeapon` on `combat.attack`, the Attack action with a melee weapon of the sheet): it spends a use of Channel Divinity and is kept on the token for 10 minutes of real time, adding the Charisma modifier (at least +1) to attack rolls with the attack of that name; `radiant` makes a hit with it Radiant; it is chosen with the attack, not asked after the hit, so a player who wants to decide once the hit is known needs you to adjust the damage by hand. Its light, ending it early and whether the weapon is still carried are yours. *Radiant Strikes* adds 1d8 Radiant to melee weapon and Unarmed Strike hits. *Paladin's Smite* is a use on the sheet (`Paladin's Smite` in `featureUses`, back on a Long Rest) offered as **Divine Smite (no slot)** in the Divine Smite question. *Abjure Foes* is a `combat.save` from the sheet with a 60 ft range, refused for more creatures than the Charisma modifier (at least one); a failed Wisdom save gives Frightened as a condition mark for 10 of the Paladin's turns, and any damage through the server takes it off. Whether the Paladin sees each target, and the limit of one of move, action or Bonus Action on an abjured creature's turn, are yours. *Aura of Courage* and *Aura of Devotion* use the range and rules of Aura of Protection (30 feet with *Aura Expansion*, for all three): the server does not apply Frightened or Charmed from a stat block's effect or from Abjure Foes to a creature in the aura, and a Frightened creature in the aura attacks and makes checks without the Disadvantage. A condition you put on a token by hand is not refused, and one given outside the aura stays on the token: it only stops counting while the creature stands in the aura. *Restoring Touch* lets Lay on Hands end Blinded, Charmed, Deafened, Frightened, Paralyzed or Stunned for 5 points each. *Smite of Protection*: after a Divine Smite, the Paladin and its allies in the Aura of Protection have Half Cover until its next turn starts. *Holy Nimbus* (a Bonus Action, 10 minutes, once until a Long Rest or for a level 5 slot): the aura gives Advantage on saves forced by a Fiend or an Undead, and an enemy that starts its turn in it takes Radiant damage equal to the Charisma modifier plus the Proficiency Bonus. *Faithful Steed* is a cast of Find Steed without a slot, once until a Long Rest. Turn Undead against an Undead in such an aura is yours to run.
- **Hunter's Mark.** `combat.concentrate` with the spell and a `targetId` marks that creature (a Bonus Action on the Ranger's turn). While the Ranger concentrates on it, its attack hits on the marked creature add 1d6 Force, named in the log. The slot or Favored Enemy use, and the Advantage on Wisdom (Perception or Survival) checks to find it, are yours.
- **Ranger and Hunter features.** The server applies, from the Ranger's level: Foe Slayer (Hunter's Mark rolls a d10), Precise Hunter (Advantage against the marked creature), Relentless Hunter (damage does not break concentration on Hunter's Mark), Tireless (`combat.feature`: 1d8 + Wisdom Temporary Hit Points as the Magic action, and a level of Exhaustion off as a Short Rest ends) and Nature's Veil (`combat.feature`: Invisible until the end of the Ranger's next turn). For a Hunter (`subclass` Hunter on the sheet): Hunter's Lore (the player who marks a creature is told its Immunities, Resistances and Vulnerabilities; nobody else is), Superior Hunter's Prey (once per turn the player is asked which creature within 30 feet of the marked one takes the mark's die too; the list leaves out the Hunter's own side) and Superior Hunter's Defense (after damage from an attack or a save the server rolls, the player is asked which damage type to resist until the turn ends, for the reaction). Hunter's Prey and Defensive Tactics each offer two options, and the server reads which from a feature's **name** on the sheet (the builder asks and writes it; see **Feature options** below). A sheet that lists only `Hunter's Prey` or `Defensive Tactics` gets neither. Left to you: swapping the option on a rest (the player changes it in the sheet editor), damage applied by hand (it asks nothing and Colossus Slayer does not see it), Superior Hunter's Prey on a creature of the Hunter's own side, Deft Explorer, Roving and Feral Senses (put the Expertise, the Speed and the Blindsight on the sheet), and Nature's Veil outside combat, where you take the Invisible condition off.
- **Divine Spark.** A Cleric sheet with a use of Channel Divinity left lists three actions, resolved by `combat.heal` (healing) or `combat.save` (Radiant or Necrotic, a Constitution save for half against the spell save DC); either spends the use and the Magic action. It is refused aimed at the Cleric itself. Turn Undead has its own bullet, next.
- **Turn Undead.** Resolved by `combat.save` from the Cleric's sheet, against Undead only (the stat block's `creatureType` says so; another target is refused). A failed Wisdom save gives Frightened and Incapacitated, kept as condition marks for 10 of the Cleric's turns; any damage to the creature takes both off. Destroy Undead and other effects are yours.
- **Cleric features and the Life Domain.** Read from the sheet. *Sear Undead* (Cleric 5): Turn Undead rolls Wisdom-modifier d8s (at least one) once, and each Undead that fails takes the total as Radiant damage, against its Resistances and Immunities; the damage is dealt before the effect starts, so it does not end it. It is always rolled; give the Hit Points back if the player would rather not. *Life Domain*, by the features' names on the sheet (`Disciple of Life`, `Blessed Healer`, `Supreme Healing`, `Preserve Life`): a healing spell cast through `combat.heal` with a slot restores 2 + the slot's level more, the Cleric regains as much when the creature healed is another, and Supreme Healing takes each healing die (a spell's, Divine Spark's) at its highest number. Preserve Life is a button in the turn bar: the player divides five times the Cleric level among creatures; the server refuses one that is not Bloodied or is beyond 30 feet, restores none above half its Hit Point maximum, and spends the use and the Magic action. *Blessed Strikes* (Cleric 7) needs the option named on the sheet (see **Feature options** below); a feature that names neither applies nothing. Divine Strike is asked of the player after a weapon hit, once on each of the Cleric's turns (1d8 Radiant or Necrotic, 2d8 from Cleric 14); Potent Spellcasting adds the Wisdom modifier to the damage of the sheet's Cleric cantrips. Yours to run: healing that comes on a later turn or from a spell the server does not roll (Aura of Life), Blessed Healer for a spell that heals several creatures (it is applied on each `combat.heal`, so take the extra back), and Thaumaturge's bonus to Arcana and Religion checks (the builder writes Divine Order's proficiencies and cantrip; see **Granted spells**). *Divine Intervention* is an action in the attack menu: the player picks a Cleric spell of level 5 or lower, which is then listed with **(Divine Intervention)** and cast without a slot. With *Greater Divine Intervention* the list has Wish; once Wish is cast that way the feature is back only after 2d4 Long Rests, which the server rolls and counts. Potent Spellcasting's Temporary Hit Points (*Improved Blessed Strikes*) go to one creature within 60 feet, asked after the cantrip deals damage.
- **Wild Shape.** `combat.feature` `Wild Shape` with a `form` (a Beast of the reference document the Druid's level allows) spends a use and the Bonus Action, keeps the form in the token's metadata (`wildShape`) so it outlasts the fight, and gives Temporary Hit Points equal to the Druid level (they do not add up). While in the form the server uses the Beast's actions, Armor Class and physical scores. `End Wild Shape` leaves it. The form ends when the Druid is Incapacitated. How long it lasts, and the four known forms, are yours to keep.
- **Warlock invocations.** Agonizing Blast and Repelling Blast are read off the sheet's features, the cantrip named in brackets (Eldritch Blast when none is). Agonizing adds the Charisma modifier to the cantrip's damage; Repelling asks the Warlock's player after a hit and pushes a Large or smaller target 10 ft. Eldritch Blast's beams (by character level) are fired from the attack menu, one each in turn at the creatures ticked; how many a turn's casting makes is yours to hold to.
- **Warlock features and the Fiend Patron.** Read by name off a Warlock's sheet. Pact Magic slots sit with the sheet's other slots at the level the Warlock table gives; `combat.rest` `shortFinish` gives the expended ones back (up to the Pact Magic count, for a gestalt that shares the level), and `magicalCunning` gives back half the count rounded up (all at level 20), once until a Long Rest, refused to a player while combat is active. The pact weapon is the sheet attack `Pact of the Blade (…)` names, or one with "pact" in its name, with the numbers the sheet writes in it. When the sheet lists Pact of the Blade and has no such attack, the menu adds `Pact Weapon (…)`: the weapon the invocation names, or a Longsword, proficient and made with Charisma when that is better. `combat.attack` takes `pactDamage` for it, counts two or three attacks with Thirsting and Devouring Blade (every attack of the Attack action that turn must be with the pact weapon: one with another weapon, before or after, leaves the action at the sheet's ordinary count, also after an Action Surge that turn), and asks after a hit for Eldritch Smite and Lifedrinker, once a turn each. Dark One's Blessing is given when an attack or a `combat.save` effect drops an enemy, to the Warlock that did it and to any within 10 feet; an enemy here is any creature token that is not on the Warlock's own side, so a neutral or unmarked creature counts and an object or an ally does not (take the Temporary Hit Points off the sheet when the table disagrees); damage from falls and other sources does not trigger it, and `combat.undo` does not take back a bystander's Temporary Hit Points. Dark One's Own Luck is asked after a failed `combat.save` or `combat.check`, and after a check with no DC; death saves, Concentration saves and saves the server rolls inside other features are not asked about. Fiendish Resilience's type is the one in the feature's brackets, never Force; the player changes it after a rest (see **Feature options** below). Hurl Through Hell is asked after any hit, once a turn: the server rolls the Charisma save, the 8d10 Psychic damage for a non-Fiend (by the stat block's creature type) and marks Incapacitated until the end of the Warlock's next turn; in a fight the token leaves the players' map until then, and comes back to its space or the nearest free one (you see it all along, faded). Devil's Sight sets a new token's sight radius to 120 feet; it does not see through magical darkness any differently from Darkvision here. Mystic Arcanum's spells, chosen in the builder, are cast once a Long Rest without a slot (see **Granted spells**). The invocations that cast a spell (Armor of Shadows, Mask of Many Faces, One with Shadows, which needs Dim Light or Darkness, and the others) list it with their own name, cast without a slot. Eldritch Spear lengthens the range of the cantrip it names, and Eldritch Smite and Lifedrinker are asked after a hit. *Gift of the Protectors* names creatures (as many as the Charisma modifier) that drop to 1 Hit Point instead of 0, once until a Long Rest. *Witch Sight* and the Truesight and Blindsight of other features see an Invisible creature within their range. Left to the table: what the patron answers, Gaze of Two Minds, and the special familiars of Pact of the Chain and their better attacks.
- **Arcane Recovery.** `combat.rest` `shortFinish` with `recover` (the levels of the slots, one entry each) recovers them for a Wizard: a combined level up to half the Wizard level rounded up, none of level 6 or higher, once until a Long Rest (a use in `featureUses`, given back by the Long Rest).
- **Druid features.** Land's Aid is two listed actions while the sheet (Druid 3, a feature named Land's Aid) has a use of Wild Shape left: `Land's Aid` through `combat.save` with the creatures chosen as `targetIds` and an optional `healId` (the creature healed must be within the Sphere's radius of the square aimed at, or within its width of every creature that saves; the server does not otherwise check who stands in an area), and `Land's Aid (healing only)` through `combat.heal`. Elemental Fury's option is read from a feature's name: one with "Primal Strike" in it has the player asked on a hit with a sheet attack that is not an Unarmed Strike or a spell, or with a Beast's action in a Wild Shape form, once on each of its own turns (never on a reaction); one with "Potent Spellcasting" adds the Wisdom modifier to cantrips of the Druid list and to the cantrip of the land's Circle spells. A sheet that lists only "Elemental Fury" gets neither. `combat.feature` `Wild Resurgence` and `Wild Companion` spend what the rules say; the level 1 slot Wild Resurgence gives is one the sheet has expended, so with none expended it is refused and an extra slot is yours to track. Natural Recovery (a Druid 6 sheet that lists it) uses `combat.rest` `shortFinish` with `recover`; a gestalt Wizard uses Arcane Recovery first. Nature's Ward (Druid 10, listed) refuses the Poisoned condition when the server gives it (a stat block's rider, Cunning Strike), not when you set it by hand, and its Resistance needs the land in the feature's name (see **Feature options** below). Beast Spells (Druid 18) lists the sheet's spells in a form; the exception for costly Material components is yours. Natural Recovery's free cast lists the spells of the land the sheet names, one of them until a Long Rest. *Archdruid* gives back a use of Wild Shape as Initiative is rolled with none left, and turns uses into a spell slot (two levels a use, once until a Long Rest) from the attack menu. Still yours to run: Nature's Sanctuary, the familiar, and Wild Shape's duration and known forms.
- **Feature options.** Where a feature offers options (Blessed Strikes, Elemental Fury, the Circle of the Land's land, a Fighting Style, Hunter's Prey, Defensive Tactics, Metamagic, Elemental Affinity, Eldritch Invocations, Fiendish Resilience, Boon of Irresistible Offense, a Dragonborn's ancestor, a Tiefling's legacy, an Elf's or a Gnome's lineage, and Divine Order and Primal Order, which the builder alone uses), the server reads which one a character took from the feature's name on the sheet (the species' from `race`). The guided builder asks for each at the level it comes and writes the name; on an existing sheet in a D&D 5e campaign, the editor offers a select beside such a feature that rewrites its name. The names are in one table in the Player guide (**Feature options**) and in `backend/src/rules/dnd/featureChoices.ts`, whose test holds each one against the function that reads it. A feature whose option is not named works without it; the option stays the table's. Swapping an option on a rest is the player's edit; the server does not enforce when.
- **Spellcasting of a built character.** The guided builder writes a caster's spellcasting ability (Intelligence for a Wizard; Wisdom for a Cleric, Druid or Ranger; Charisma for a Bard, Paladin, Sorcerer or Warlock; the first casting class's under gestalt), its spell save DC (8 + Proficiency Bonus + that modifier) and its spell attack bonus (Proficiency Bonus + that modifier), worked out as the sheet editor does, so the spells a player adds are in the attack menu at once. The spells it writes are the ones the player picked in the builder's **Spells** step (see the next bullet).
- **Equipment and spells of a built character.** The guided builder writes the starting equipment chosen (the first class's package and the background's, read from the reference document's "Choose A or B" sentences) into the inventory and the gold, wearing the armor and Shield the class is trained in, and makes one attack row of each weapon, as the sheet editor's **Add a weapon** does: Strength, Dexterity for a ranged weapon, the better with Finesse, Martial Arts for a Monk's weapons, plus the Proficiency Bonus when the classes give proficiency; a fighting style is added when the attack is rolled, not on the sheet. The weapons the player ticked for Weapon Mastery are marked as the ones whose mastery it uses. The server checks the cantrips and prepared spells against each casting class's table (Cantrips and Prepared Spells columns), its list and the levels it has slots for (a Warlock's Pact Magic slot level), and a Wizard's spellbook (6 + 2 a level, with no more spells of a level than the levels that had those slots allowed); spells a feature always prepares are added and not counted. A Thaumaturge or Magician picks one more cantrip, a Protector or Warden adds Martial weapons and Heavy or Medium armor to the training the equipment is checked and worn by, and a Circle of the Land Druid gets its land's spells by Druid level (rows at 3, 5, 7 and 9), always prepared. Left to the sheet and the table: the swaps the rules allow on a rest (a High Elf's cantrip, a Land Druid's new land, prepared spells); those of a level are asked on levelling up.
- **Metamagic.** `combat.save` and `combat.attack` take a `metamagic` option chosen as the spell is cast, checked against the sheet's features and Sorcery Points and spent with the cast: Careful (the creatures picked succeed, half damage becomes none), Heightened (one target with Disadvantage), Distant (range doubled, Touch to 30 ft), Quickened (a Bonus Action instead of the Magic action), Extended (twice the time, to 24 hours at most, and Advantage on the saves that keep its concentration), Subtle (no words: it can be cast in a Silence, and nobody is asked for a Counterspell) and Twinned (one more creature for a spell a higher slot gives one more, with the same slot). They work on every spell of the menu: `combat.heal` and `combat.cast` take them too. With Sorcery Incarnate two different options go on one spell while Innate Sorcery is active, and Arcane Apotheosis makes one free a turn. Quickened Spell's rule about other level 1+ spells that turn is yours to hold to. Seeking Spell (a missed spell attack, d20 rerolled) and Empowered Spell (the lowest damage dice rerolled, up to the Charisma modifier) are asked of the Sorcerer's player after the roll, for 1 Sorcery Point each, and need the points left over what was spent at casting. Empowered Spell stacking with another Metamagic option on the same spell is allowed by the rules and by the server.
- **Sorcerer features.** `combat.feature` takes `Font of Magic` with `create` (a slot of level 1 to 5 for 2, 3, 5, 6 or 7 Sorcery Points, from Sorcerer level 2, 3, 5, 7 or 9; a Bonus Action) or `convert` (a slot expended for points equal to its level, no action, never above the maximum). A created slot gives back an expended one of that level first; with none expended it raises the sheet's total and is noted in the sheet's `createdSlots`, which a Long Rest takes away. `Innate Sorcery` (a Bonus Action, 2 uses until a Long Rest, only during a fight) is kept as a mark for ten of the Sorcerer's turns: +1 to the save DC of its spells and Advantage on its spell attack rolls. The server cannot tell a Sorcerer spell from another class's on a gestalt sheet, so every spell the sheet casts gets both. With no use left, a Sorcerer of level 7 pays 2 Sorcery Points (Sorcery Incarnate). Transmuted Spell is a `metamagic` option with a `damageType`. Sorcerous Restoration is `combat.rest` `shortFinish` with `restore`: up to half the Sorcerer level in points, once until a Long Rest. Draconic Resilience is written into Hit Points and Armor Class when a Sorcerer of level 3 or higher is built (the SRD has the one subclass); on a sheet levelled by hand the Hit Points are yours to add. Elemental Affinity is read from a feature named with its type (`Elemental Affinity: Fire`): Resistance, and the Charisma modifier on the first damage roll of that type of each spell the server resolves, a Transmuted one included. For a spell cast as several `combat.attack`s (Scorching Ray), that is each of them: take the extra off by hand if you rule it once per casting. *Dragon Wings* (a Bonus Action, a Fly Speed of 60 feet for an hour, once until a Long Rest or for 3 Sorcery Points) and *Dragon Companion* (Summon Dragon without a slot, once until a Long Rest) are in the attack menu.
- **The Evoker.** A Wizard whose sheet lists the feature has it. Sculpt Spells (`combat.save` with `sculpt: { targetIds }`) makes up to 1 + the slot's level of an Evocation spell's other targets succeed and take no damage; a player cannot pick a creature the caster cannot see, and you can. Potent Cantrip deals half a cantrip's damage on a miss or a successful save, and nothing else of the cantrip. Empowered Evocation adds the Intelligence modifier to one damage roll of an Evocation spell on the Wizard list. Overchannel (`overchannel: true`) makes a Wizard spell cast with a slot of level 1–5 deal maximum damage; uses are counted on the sheet until a Long Rest, and each after the first deals the Wizard 2d12 Necrotic a slot level, 1d12 more each time, past Resistance and Immunity. Yours to judge: whether a spell was prepared as a Wizard spell on a multiclass sheet (the server goes by the Wizard spell list), Overchannel on damage a spell deals on later turns or on spells the server does not roll, and Empowered Evocation on a spell that makes several attack rolls, where each `combat.attack` adds it (Scorching Ray: take the extra off after the first ray). The half damage of a Potent Cantrip miss raises none of the questions asked after a hit: a Lore Bard's Cutting Words on that damage, or a Hunter's Superior Hunter's Defense against it, are yours to apply.
- **Magic Missile.** Cast with `combat.save` and `darts` (how many strike each target): no roll, each dart its own 1d4 + 1 Force, each target within range, not behind total cover and seen by the caster. The attack menu shares the darts out among the creatures ticked, one each in turn. Whether the darts are one source of damage for a concentration save (the server makes one save for each creature struck) is yours.
- **Wizard features left to the table.** Scholar, Memorize Spell and Evocation Savant change what is on the sheet or how a spell is prepared, not a roll. *Ritual Adept* lists the Rituals of the spellbook (the sheet's spells) that are not prepared, cast as Rituals only, outside a fight; the spells of *Spell Mastery* and *Signature Spells*, chosen in the builder, are listed without a slot (see **Granted spells**).
- **Every choice is asked.** The server works out what a species, background, class, subclass and feat give to choose (`rules/dnd/buildQuestions.ts` for a new character, `levelUp.ts` for a level) and does not build a character or save a level while one is open: skills (Skillful, Keen Senses, Skilled, Bonus Proficiencies), Versatile's feat, languages, tools and instruments, Expertise, Weapon Mastery, the spells a feature lets the player pick (Magical Discoveries, Evocation Savant, Spell Mastery, Signature Spells) and the rest of the **Feature options**. Choices the rules let change on a rest are asked once and changed on the sheet afterwards. The Wild Shape forms a Druid knows are asked and written into the feature's text; in combat every form its level allows is still offered, so which it knows is the table's to keep.
- **Levelling up.** **Level up** on a D&D 5e character (its sheet, the roster, the Characters page) is for its owner and for you. The server works the level out by the campaign's character rules, shows what changes and saves only that difference: Hit Points (average or rolled by the server, the larger Hit Die once in gestalt, a higher Constitution modifier for every level), Hit Dice, Proficiency Bonus, features, subclass, feats and ability score points, slots, spells with the swaps a level allows, and the new maximum of counted uses. What is spent stays spent, a number changed by hand keeps the change, and homebrew entries, inventory, notes and the figure are left alone. Experience points are not counted: when a level is earned is your call. There is no switch that fixes average or rolled Hit Points; agree on it at the table. A sheet made by hand is read as far as it can be, and the player is asked for the rest; a class outside the reference document is refused with the reason, and another subclass can be taken with its features written by the player. **In a running fight** a player cannot level a character: its turn, marks and slots were counted at the old level, and the rules give experience after the encounter. You can, by ticking the box that says so; the new numbers count from that moment, nothing spent is given back, and marks already on the board stay as they were rolled.
- **Granted spells.** The guided builder writes the spells of Magic Initiate (two cantrips and a level 1 spell of the Cleric, Druid or Wizard list; the Acolyte's and Sage's lists are their backgrounds'), of an Elf's or Gnome's lineage and a Tiefling's legacy (its cantrip, Otherworldly Presence's Thaumaturgy, and the spells of character levels 3 and 5) and a Warlock's Mystic Arcanum (levels 6 to 9 at Warlock 11, 13, 15, 17) into the sheet's cantrips and prepared spells, and lists each in `spellcasting.grantedSpells` with its source, the ability chosen for it and its casts without a slot. The server casts those spells with that ability (Proficiency Bonus + its modifier, DC 8 + both; the sheet's other bonuses to spell attacks and DCs are not added to them) and lists each free cast as its own action, `Misty Step (Elven Lineage)`, which spends a use counted in `featureUses` and given back on a Long Rest; Shield or Hellish Rebuke granted that way is offered first in the reaction prompt as `Shield (Magic Initiate, no slot)`. Mystic Arcanum is only cast that way. A character with no casting class gets the granted ability as its sheet's spellcasting ability. A Forest Gnome's Speak with Animals has as many casts as the Proficiency Bonus at the level the character was built; levelling up writes the new species spell and that count. Thaumaturge's and Magician's bonus to Intelligence checks is not applied.
- **Feats.** Character creation writes Alert into Initiative and Dwarven Toughness into Hit Points. In combat the server reads the sheet's features for Savage Attacker (once a turn, the better of two weapon damage rolls, said in the log), Archery (+2 to Ranged weapon attack rolls, on top of the sheet's bonus) and Great Weapon Fighting (Two-Handed melee weapons). Alert's Initiative Swap is asked after its roll, with the allies in the order who can act, and waits until each of them has rolled; if you start the fight before that, it is still asked when the last of them has, unless the character with Alert has had its turn or acted by then; Skilled's proficiencies are asked and written, and Magic Initiate's spells are the builder's (see **Granted spells**); Grappler is below.
- **Heroic Inspiration.** Kept on the character's sheet as `inspiration` (the sheet's Inspiration checkbox), one at a time. You give it: on the character's turn press **Inspire** in the turn bar (`combat.feature` with `Heroic Inspiration`, the DM only), or tick the checkbox on its sheet at any time. While it is held the turn bar shows a **Heroic Inspiration** marker; clicking it expends it (`Spend Heroic Inspiration`, you or the character's player), which is how a reroll the server doesn't make is paid for. The server asks the character's player (`combat.prompt`, option `Heroic Inspiration`) after a d20 it rolled for the character missed or failed: the attack roll in `combat.attack`, the character's own save in `combat.save` (in the same prompt as Indomitable and Disciplined Survivor: one of them per save), and a check with a DC in `combat.check`. One d20 is rolled again, the lower of the two with Advantage or Disadvantage, and the new roll stands; it is asked before Bardic Inspiration and Stroke of Luck, which then apply to the new roll. To keep the prompts few it is not offered on a success, a damage die, a death save, Initiative, or any roll made by hand: those rerolls are the table's, with the marker to expend it. A Human regains it as you give a Long Rest (Resourceful, said in the rest's summary). A Champion with Heroic Warrior gains it at the start of each of its turns in the tracker when it has none. Passing it to another character when its holder gains one more is yours to do. Stat blocks have no sheet, so monsters hold none.
- **Grappler and Epic Boons.** Read from the sheet's features, however the feat is written. Grappler: an Unarmed Strike's Grapple that works (and Punch and Grab) records who grappled the token (`metadata.grappledBy`); while the token keeps the Grappled condition, that creature's attack rolls against it have Advantage if its sheet lists Grappler (`Advantage: Grappler` in the roll's reasons). The record is only replaced by another Unarmed Strike grapple, so if the creature escapes and a monster's own attack grapples it later, set the roll's mode yourself. Punch and Grab is asked of the attacker once per turn after an Unarmed Strike (the Damage option) hits on its own turn as part of the Attack action, the target not already Grappled and no more than one size larger; the target then saves with the better of Strength and Dexterity against the Grapple DC, with its conditions and Aura of Protection but without the after-roll features (Indomitable, Heroic Inspiration) being offered. Fast Wrestler is not resolved: the VTT charges no extra movement for dragging anyone. Boon of Combat Prowess: after a miss that nothing else turned, the attacker is asked (`Boon of Combat Prowess`); the miss becomes a hit, not a Critical Hit unless the d20 itself was in the critical range, and it is not asked again until that creature's next turn starts in the tracker (outside a fight the limit is yours). Boon of Irresistible Offense: Resistance to Bludgeoning, Piercing and Slashing is left out of the target's defences for that creature's attacks and save effects, and a natural 20 (or a d20 turned into one) on an attack roll adds flat damage of the attack's type equal to the score the feature names in parentheses, or the higher of Strength and Dexterity when it names none. Boon of Fate: a creature with it within 60 feet that sees a D20 Test succeed or fail is asked whether to roll 2d4, added or taken away, once until Initiative is rolled or a rest; the saves of a save action are not asked about. Boon of Spell Recall: a slot of level 1 to 4 is kept when the d4 matches its level. Boon of Dimensional Travel: after the Attack or Magic action, a teleport of up to 30 feet from the attack menu. Boon of the Night Spirit: *Merge with Shadows* makes it Invisible in Dim Light or Darkness; its Resistances there are yours. Boon of Truesight sees the Invisible within 60 feet. Magic Initiate, Skilled and Ability Score Improvement only change the sheet: the spells, proficiencies and scores written there are what the server uses (Magic Initiate's spells with their own ability and free cast, see **Granted spells**).
- **Multiattack.** A stat block's Multiattack ("makes two Claw attacks and one Bite attack", "makes three attacks, using Shortsword or Light Crossbow in any combination") shows in the attack menu with its attacks: pick the weapon where it offers a choice and press **Make them all** to roll each against the creature you right-clicked, one after another. Spreading them over several targets, or the attack a Multiattack lets you swap for something else, is done one attack at a time as before.
- **Legendary Actions.** A stat block's Legendary Actions are counted against its uses ("Legendary Action Uses: 3" in its notes, 3 when it gives none): the attack menu shows how many are left, the server refuses one on the creature's own turn or past its uses, and they all come back when its turn starts. One that makes an attack ("The aboleth makes one Tentacle attack") is made with **Make them all** and spends one use; one with its own save is made like any other. "Can't take this action again until …" and Lair uses are yours to keep.
- **Recharge.** A stat block action named "(Recharge 5–6)", "(Recharge 6)" or similar is spent once used in a fight: the attack menu shows it as **not recharged** and the server refuses it until, at the start of the creature's turn, a d6 it rolls (in the log) comes up high enough. "Recharge after a Short or Long Rest" is yours to track.
- **Conditions from monster actions.** When a stat block's action says what a hit or a failed save leaves on the target ("If the target is a Large or smaller creature, it has the Grappled condition", "Failure: … the target has the Prone condition"), the server gives the token that condition, checking the size against the token's squares (one square counts as Medium), and the log says so. One that lasts "until the start (or end) of" the attacker's or its own next turn is taken off by the server when that turn starts or ends; one the target "repeats the save at the end of each of its turns" against is rolled by the server as that creature's turn ends (logged; a success takes the condition off); any other duration ("until the grapple ends", "after 1 minute") is written in the log and ending it is yours, as are conditions hung on anything else ("if the target fails by 5 or more"). A creature whose stat block lists the condition among its Condition Immunities is not given it (the log says so).
- **Undo.** **Undo** on the turn bar puts back the last attack, save, heal, fall or class feature the server resolved (up to five, one at a time): the Hit Points and conditions of the map's tokens, the sheets of the characters it touched (a spent slot or use, a death save) and the turn's state, with the marks it left (a spell's condition, a concentration, Bless and the other spells that change numbers) and the spell areas it placed. Undoing a Hold Person takes off both the Paralyzed and its repeated save; undoing a Spirit Guardians takes its area off the map. Once the turn has passed, Undo leaves the order, the round and whose turn it is alone, and takes back only what the action did. A token moved since stays where it is, other changes to those sheets since are lost with it, and the roll stays in the dice log. After the fight has ended, only the tokens and sheets go back. A restart of the server clears what there is to undo.
- **Areas aimed at a square.** In the tactical view, right-click an empty square while holding a token to aim one of its area effects there instead of at a creature; the creatures in the area are the targets, and the server refuses a square beyond the effect's range.
- **One spell with a spell slot a turn.** During a fight the server lets a creature cast one spell with a spell slot on each turn, whoever's turn it is: Healing Word and then Guiding Bolt is refused before anything is spent, a Paladin that has cast with a slot is not offered Divine Smite, and a Shield cast on a monster's turn has that turn's own allowance. Cantrips, spells cast without a slot (Magic Initiate, a species, Mystic Arcanum, a ritual, an item, a stat block's spells) and slots a feature spends without casting a spell (Font of Magic, Eldritch Smite, Wild Resurgence) do not count, nor does a spell that Counterspell stopped, since its slot is kept; Wild Companion paid with a slot does, since it casts Find Familiar. You are not refused, as with the other limits of a turn. **Undo** gives the allowance back.
- **Healing spells.** A sheet's Cure Wounds, Healing Word and their Mass versions are cast from the attack menu on one creature in range: the server rolls the dice for the slot level plus the caster's spellcasting modifier (spell attack bonus less Proficiency Bonus), heals its sheet or token, spends the slot and the action or Bonus Action, and logs it. Heal, Mass Heal, Prayer of Healing, Power Word Heal and Regenerate are cast from the same menu (see **Every other spell can be cast**). Potions are yours.
- **Spells that leave an area.** Spirit Guardians, Moonbeam, Spike Growth, Stinking Cloud, Web, Grease, Entangle, Sleet Storm, Black Tentacles, Cloudkill, Incendiary Cloud and Insect Plague, cast from the attack menu (Moonbeam, Web and the others on an empty square you click while holding the caster; Spirit Guardians on any creature, with the creatures it spares ticked under it and **Necrotic** for an evil caster), stay on the map for everyone, drawn on both views with the spell's name, and listed in the turn bar, where your **×** takes one off the map (the concentration stays). During a fight the server rolls their saves against the caster's DC, with the slot's damage: when a creature enters the area along the straight line of a move, starts or ends its turn there as the spell says (Spirit Guardians, Moonbeam, Black Tentacles, Grease, Cloudkill, Incendiary Cloud and Insect Plague at the end of a turn; Web, Sleet Storm and Stinking Cloud at the start), when Spirit Guardians' caster walks up to creatures, and when Moonbeam is moved onto them; once a turn where the spell says so. A failure gives Web's and Black Tentacles' Restrained (until the spell ends), Grease's and Sleet Storm's Prone, Sleet Storm's lost Concentration and Stinking Cloud's Poisoned until the end of that turn. These saves offer what any failed save does (Indomitable, Disciplined Survivor, Heroic and Bardic Inspiration, Countercharm, Stroke of Luck, Dark One's Own Luck, Superior Hunter's Defense), and the move or the turn change waits for the answer; Next is refused while it waits. Spike Growth deals 2d4 Piercing for every 5 feet a creature moves into or within it. Moonbeam's caster moves it from the attack menu on a square (**Move Moonbeam here**), as its Magic action, up to 60 feet; you can move any area, such as a drifting Cloudkill, from the same place. The area goes when the caster's concentration ends, when Grease's minute (10 rounds) is over, or when its time is up. An area made outside a fight is drawn too and lasts as long as its spell; a creature that moves into it, or that it moves onto, makes its save there too, once in any 6 seconds (with no turns, nothing is rolled for standing in it), and one whose caster is in the initiative order joins the fight as it starts, and one still going when the fight ends stays on the map. Silence, Darkness and Fog Cloud are drawn only: their Deafened, darkness and obscurement are yours. Their Difficult Terrain and Spirit Guardians' halved Speed are counted in the reach (see **Spells and movement**). Yours too: Stinking Cloud's lost action, Web's anchoring, fire and breaking free, Moonbeam's shape-changers, a move the server does not see (a token moved by its sheet, or a creature pushed), the heights of the tactical view (areas count squares flat), and the conjured spirits' areas. Cloud of Daggers is not in the SRD 5.2.1.
- **Spells that change numbers.** Bless, Guidance, Resistance, Shield of Faith, Haste, Heroism, Blur, Mage Armor, Barkskin, Aid and False Life are cast with `combat.heal` and `targetIds` (the attack menu's row with **Also, up to N more**); Bane, Slow and Faerie Fire are cast as their saves, and what a failed save leaves is marked on the creature. A concentration spell is a `spell` mark on each creature in the fight, ended with its caster's concentration (logged as "Bless ends on …"); outside a fight it is kept on the creatures' tokens for its time, and becomes marks when a fight starts. The server adds Bless's and Bane's d4 to attack rolls and to saves it rolls (`combat.save`, concentration saves, repeated saves), Guidance's to checks with the skill chosen, Resistance's off one hit a turn of the chosen type from `combat.attack`; adds Shield of Faith's and Haste's +2 and Slow's −2 to the AC an attack meets (after Mage Armor's 13 + Dexterity for a creature wearing no armor, and Barkskin's floor of 17), Haste's Advantage and Slow's −2 to Dexterity saves, Blur's Disadvantage and Faerie Fire's Advantage (for an attacker that sees the creature) to attack rolls; rolls Slow's Wisdom save at the end of each affected creature's turn and gives Heroism's Temporary Hit Points at the start of each of its turns. When Haste ends, its creature gets Incapacitated until the end of its next turn. Mage Armor, Barkskin and Aid are kept on the token (`spellEffects` in its metadata) and end with a Long Rest, Aid's Hit Points with them; ending them sooner (Mage Armor when armor is donned, Barkskin after its hour) is `combat.undo` or by hand. A creature benefits from one casting of a spell at a time: casting it again replaces it (Aid adds only the difference). Haste's doubled Speed, Slow's halved Speed and the lethargy's Speed 0 are counted in the turn bar and the reach (see **Spells and movement**). Haste's extra action is on the turn bar: Dash, Disengage, Hide, Utilize, or one attack made from the attack menu, which costs nothing else of the turn. A creature under Faerie Fire has no good of being Invisible, and one under Heroism cannot be Frightened. Yours: Slow's other limits, Faerie Fire's light, Blur against Blindsight or Truesight, Bless and Bane on death saves and on saves you roll by hand, Resistance on damage outside `combat.attack`, and the spells' durations.
- **Every other spell can be cast.** A spell with no attack roll, save, area or healing dice is in the attack menu too, and the server spends its slot and its action, asks for Counterspell, keeps its concentration and counts its time (rounds in a fight, the clock outside one). It resolves these: the spells kept on creatures (Invisibility, Greater Invisibility, Mirror Image, Sanctuary, Stoneskin, Protection from Energy, from Evil and Good and from Poison, Fire Shield, Death Ward, Warding Bond, Freedom of Movement, Dispel Evil and Good, Mislead, Fly, Longstrider, Enlarge/Reduce, Enhance Ability, Hex, Hunter's Mark, Divine Favor, Foresight, Mind Blank, Holy Aura, Beacon of Hope, Regenerate and their like); Heal, Mass Heal, Power Word Heal, Prayer of Healing and the mass cures; Lesser and Greater Restoration and Remove Curse; Revivify, Raise Dead and the Resurrections; Spare the Dying; Dispel Magic, on a creature; Power Word Kill and Stun; Misty Step and Dimension Door; Animate Dead, Create Undead, Find Familiar, Find Steed, Giant Insect, Summon Dragon and Animate Objects, whose creatures are tokens its caster controls, right after it in the initiative order; and Polymorph, Animal Shapes, Shapechange and True Polymorph into a creature. Any other spell is cast as its text: the chat shows it and the table plays it. A caster ends a spell it keeps with **End …** at the top of its attack menu, and **Undo** covers all of it, the creatures and the teleports included. A creature on another plane (Etherealness) keeps its token, and nothing can be aimed at it. What stays yours in these: whether a target is willing (the server asks no save of a creature on the caster's side, or a player's for a player), whether an Unarmed Strike, a weapon or an object qualifies, the time a body has been dead, the -4 after Raise Dead, commands to the undead and what the caster's own touch through a familiar reaches. You can overrule any refusal of a target you see, and end a spell with the caster's token in hand.
- **Wall spells.** Wall of Fire, Blade Barrier, Wall of Thorns, Wall of Force, Wall of Stone and Wall of Ice are cast from the attack menu opened on an empty square while you hold the caster: for a **line**, press **Start here** on the square where it starts (the menu closes), then open the menu on the square where it ends and cast (`combat.save` with `point` and `zone.wall.to`); for a **ring**, pick **Ring** and its radius on the square at its centre (`zone.wall.radiusFeet`). Wall of Fire also asks which side burns (north, south, east or west of a line, inside or outside a ring). The server lays the squares (a line up to the spell's length: 60 ft for Wall of Fire and Wall of Thorns, 100 ft for the others; a ring up to 20 ft across, 60 for Blade Barrier, 30 for Wall of Stone), refuses a longer one or an end out of range, and keeps the wall as a spell area until the caster's concentration ends; it is drawn on both views, its burning side in orange and a wall nobody moves through darker. The creatures in its squares as it appears save (Wall of Fire, Blade Barrier, Wall of Thorns, and Wall of Ice's cold for a creature it cuts through). **Wall of Fire** then deals its damage with no save to a creature that enters the wall the first time on a turn, and to one that ends its turn in it or within 10 feet of the burning side. **Blade Barrier** and **Wall of Thorns** make a creature that enters them or ends its turn there save, once a turn (Wall of Thorns' later damage is Slashing), and are Difficult Terrain (Wall of Thorns: 4 feet a foot). **Wall of Force**, **Wall of Stone** and **Wall of Ice** are squares nobody moves through: the reach goes round them and a player cannot put a token on one. A wall stays where it was made (**×** in the turn bar takes it off). Yours: line of sight (draw the wall with the **Walls** tool when it is opaque: Wall of Fire, Wall of Thorns, Wall of Stone, Wall of Ice), heights, walls of panels in other shapes than a line or a ring (domes, bridges, floating or horizontal walls), pushing a creature a wall cuts through to one side, Blade Barrier's cover, breaking a section of Wall of Stone or Ice and the frigid air left behind, Wall of Stone becoming permanent, Disintegrate on Wall of Force, and Wall of Thorns' extra 1d8 a slot level. **Prismatic Wall** is placed the same way (a line up to 90 ft or a ring 30 ft across, for 10 minutes) and only drawn: its layers, its light, the Blinded condition near it and the creatures it spares are yours.
- **What a spell does besides its damage.** A spell made with an attack roll or a save also does what its text adds, where the server can: Guiding Bolt's Advantage on the next attack roll, Vicious Mockery's Disadvantage on the target's next one, Chill Touch (no Hit Points regained), Starry Wisp (no benefit from Invisible), Shocking Grasp (no Opportunity Attacks), Ray of Frost (Speed shown 10 feet lower), Acid Arrow (half on a miss, and its later damage), Vitriolic Sphere's later damage, Vampiric Touch's healing, Ice Knife's burst, Conjure Fey's Frightened, Harm's lower Hit Point maximum, Ray of Enfeeblement, Bestow Curse and Phantasmal Killer; Banishment and Maze put the creature out of reach until they end; Prismatic Spray rolls a ray for each creature; Divine Word kills or gives its conditions by the Hit Points each creature has; Thunderwave and Gust of Wind push (up to the first square another creature is in). Command is obeyed as the creature's turn starts: Grovel and Halt are applied; for Approach and Flee the server walks its token by the shortest way open to it (walls, creatures and its Speed counted), which can draw Opportunity Attacks and can be undone; Drop is said in the log. Confusion rolls its d10 at the start of each turn and says what comes up. Spells with a choice (Command, Chromatic Orb, Sorcerous Burst, Bestow Curse, Eyebite…) ask it in the attack menu. When two of Chromatic Orb's d8s match, the orb can leap: **Chromatic Orb: leap** is under **Spells you keep going**, a new attack on another creature within 30 feet of the last, up to once a slot level. Gust of Wind asks a Strength save of each creature that ends its turn in the Line and is turned with a Bonus Action, aimed at a square: the Line is the row of squares pointed along and the one to its left. A creature under Irresistible Dance, Maze, Phantasmal Force or Ensnaring Strike has the action that frees it in its menu. Conjure Celestial's *Healing Light* and Goodberry's berries (a Bonus Action each, or handed over) are in the menu too. Yours: what Heat Metal makes drop, the dearer movement against Gust of Wind, whether Phantasmal Force's phantasm is dangerous (its 2d8 a turn is under **Spells you keep going**), Petrified and the plane of Prismatic Spray's Indigo and Violet, who a creature killed by Finger of Death rises for, and the walls and floors a push would meet.
- **Creatures that are away.** Under Banishment, Maze, and Blink on the turns its d6 says so, a creature is off the players' map: nobody but you is sent its token, nothing can be aimed at it, and its place in the order stays. It comes back to the space it left, or the nearest free one. Its own player does not see it meanwhile, so make Maze's check for it. An Aberration, a Celestial, an Elemental, a Fey or a Fiend banished for the whole minute does not come back: its token stays hidden, for you to delete or to show, and holds no space, so others can walk onto its square. Ending the spell, or an undo, brings a creature back at once.
- **Spells made with a weapon.** After a hit on its own turn with the Bonus Action left, a player whose sheet has them prepared is asked, in the Divine Smite question, for **Searing Smite** (1d6 Fire more, then 1d6 at the start of each of the target's turns until its Constitution save succeeds), **Shining Smite** (2d6 Radiant more, then Advantage on attack rolls against the target and no benefit from Invisible) and **Ensnaring Strike** (a Strength save, with Advantage for a Large creature, or Restrained and 1d6 Piercing at the start of its turns); each adds a die a slot level. They are in no menu of their own. **Magic Weapon** goes on the first weapon of the sheet its creature attacks with after the cast (the log names it); whether that weapon is nonmagical is yours. **Shillelagh** changes a Club or Quarterstaff on the sheet, with Force damage if chosen as it is cast, and **True Strike** is listed once for each weapon attack of the sheet. **Conjure Minor Elementals** adds its dice to every hit on a creature within 15 feet, of the type chosen as it is cast (by the book, with each attack). Yours: another creature's check to break the vines, the Difficult Terrain round the elementals, and the light of Shining Smite.
- **Spells three saves settle.** Contagion and Flesh to Stone repeat their save at the end of each of the creature's turns, and the server counts: the third success ends the spell, the third failure makes Contagion last out its 7 days and Flesh to Stone's creature Petrified while the spell lasts. Yours: Petrified for good after a full minute's concentration, a Construct's automatic success, the Speed of 0 after a first success, and the save against an effect that would cure the Poisoned condition.
- **Spells that act again on later turns.** While its caster keeps one going, the attack menu has a group **Spells you keep going** with what it can do now, at no slot: Spiritual Weapon, Arcane Sword, Arcane Hand (Clenched Fist), Flame Blade, Produce Flame, Vampiric Touch, Call Lightning, Sunbeam, Eyebite, Heat Metal, Telekinesis, Flaming Sphere (rammed, or a creature ending its turn beside it), the spirits of Conjure Animals, Conjure Fey and Conjure Elemental, Guardian of Faith, Faithful Hound, and Delayed Blast Fireball's bead, which grows by 1d6 each of the caster's turns; Dragon's Breath is offered to the creature it was cast on. Where the weapon, the sphere, the hand or the spirit stands is yours: it has no token, and the range is measured from the caster. So are the once-a-turn limit of the entries that take no action, Guardian of Faith's end after 60 damage, the other three uses of Arcane Hand, and a Delayed Blast Fireball whose concentration is broken, which explodes by its text: make its **explode** entry first, or roll it.
- **Spells and movement.** The turn bar and the tactical view's reach count Haste's doubled Speed, Slow's halved Speed (after the Slow mastery, Hamstring Blow and a saved Stunning Strike), and a Speed of 0 under Haste's lethargy or Hypnotic Pattern (such a creature cannot **Stand up** either). In a spell's area, each foot into a square of Difficult Terrain costs a foot more (Spike Growth, Web, Grease, Entangle, Sleet Storm, Black Tentacles, Insect Plague, Blade Barrier; 3 more in Wall of Thorns); it does not stack with itself or with squares you marked. In Spirit Guardians, a creature it affects (not its caster, nor those spared) pays double for each foot. Like all movement, this is shown, not enforced: a token can still be put down out of reach. Yours: Plant Growth's overgrowth, Ice Storm's and Earthquake's Difficult Terrain, and flying over an area.
- **Concentration.** A caster concentrating on a spell (started by a concentration spell the VTT casts, or by **Concentrate** on the turn bar for one cast by hand) is shown as **Concentrating (spell)** in the tracker. Damage makes it save (Constitution, DC 10 or half the damage, at most 30) as part of the hit's log line; a failure, 0 Hit Points or a new concentration spell ends it (**Eldritch Mind** gives the save Advantage; the new one as it starts to be cast, so the saves and attack rolls of the new spell are made without the old one's numbers). The conditions the spell gave through the server (Hold Person's Paralyzed, Entangle's Restrained…) come off with it, and so do the numbers it changed (Bless, Haste…), and the log says so; ending the spell's other effects on the board is yours.
- **Conditions from spells.** A spell cast through the attack menu that leaves a condition on a creature that fails its save (or that its attack hits) gives the token that condition, unless an aura, Mindless Rage, Nature's Ward or its stat block's Condition Immunities keep it off, and keeps it as the spell says. *Saved against again at the end of each of the creature's turns*, one roll for the whole spell: Hold Person and Hold Monster (Paralyzed), Blindness/Deafness (Blinded or Deafened, chosen in the menu as it is cast), Hideous Laughter (Prone and Incapacitated, and a save with Advantage each time damage reaches it), Sunburst (Blinded), Weird (Frightened, with 5d10 more Psychic on each failure), Eyebite (Unconscious, Frightened or Poisoned, as chosen), Sleep (Incapacitated, then Unconscious on a second failure; damage ends it, and a stat block immune to Exhaustion is unaffected). *Until damage reaches it*: Charm Person, Charm Monster, Animal Friendship, Suggestion, Mass Suggestion, Hypnotic Pattern (Charmed, and Incapacitated only while Charmed); the Dominate spells (Charmed) save again on damage. *Until the spell ends*: Fear, Compulsion (Frightened or Charmed), Irresistible Dance (Charmed, Disadvantage on its attack rolls and Dexterity saves, Advantage against it), Entangle, Web, Black Tentacles (Restrained), Storm of Vengeance (Deafened). *Until the caster's next turn*: Color Spray and Sunbeam (Blinded), Ray of Sickness (Poisoned, on a hit). Grease, Sleet Storm and Earthquake knock Prone, with nothing to end it but standing up. A concentration spell's conditions end with the caster's concentration. The server keeps these durations during a fight; a condition a spell gives outside one stays until you take it off. Hold Person, Hold Monster, Charm Person, Charm Monster, Blindness/Deafness, Hideous Laughter, Animal Friendship and Banishment choose one more creature for each slot level above their own (more is refused); Hold Person, Charm Person and Dominate Person refuse a stat block that is not a Humanoid, Animal Friendship and Dominate Beast one that is not a Beast (a character is never refused). Yours, as the server does not track them: "any damage" ends a charm even when the caster's enemies deal it, and the Advantage on the save when the caster's side is fighting the creature (Charm Person, Charm Monster, the Dominate spells); a Strength (Athletics) check to break free of Entangle, Web or Black Tentacles; Fear's dropped weapon, Dash and line-of-sight save; Compulsion's movement and saves; Irresistible Dance's movement; Hypnotic Pattern's being shaken awake (Sleep too; its Speed 0 is shown, as under **Spells and movement**); a stat block that does not sleep, against Sleep (an Elf's sheet is unaffected); Arcane Hand's grasp and the spells cast over a minute or more (Geas, Modify Memory, Imprisonment, Symbol).
- **Cunning Action, Monk's Focus.** The turn bar offers a Rogue (2+) Dash, Disengage and Hide as Bonus Actions, and a Monk (2+) Flurry of Blows, Patient Defense and Step of the Wind, spending a Focus Point where they ask one. The server applies them: an extra Dash, Disengage (no Opportunity Attacks for the turn), Dodge, and two Unarmed Strikes made with **Flurry of Blows strike** that don't count against the Attack action. Step of the Wind's doubled jump is yours.
- **Spells and features on the board.** In the tactical view a spell cast on creatures, a buff and a feature used from the menu show their caster casting and settle on whom they are on, as attacks and saves do. A player is shown only what is on tokens they are sent: nothing plays for a hidden or fogged creature.
- **Sneak Attack.** A Rogue's hit with a Finesse or a Ranged weapon gets its Sneak Attack dice (from the Rogue table at its level) when the roll has Advantage, or when one of its allies (same side in the tracker: the party, or a hostile creature's fellows) stands within 5 feet of the target, is not Incapacitated, and the roll has no Disadvantage. The server rolls the dice, doubles them on a Critical Hit, and allows it once on each turn; the log says **Sneak Attack (Nd6)**. A Rogue with no side (a neutral creature) gets it only with Advantage.
- **Darkness in combat.** With lighting on for the map, an attack the VTT rolls checks whether each side can see the other by the same rule the views draw (walls, lights, Global Illumination, each token's sight radius as its darkvision). An unseen target gives the attacker Disadvantage, an unseen attacker gives Advantage, and the log says why. Opportunity Attacks are offered only by a creature that can see the mover where it ends up. With lighting off, the board is treated as lit.
- **Throwing, and shooting beside an enemy.** An attack with the Thrown property, or a stat block's *Melee or Ranged* attack (a Javelin), reaches past its melee reach to its thrown range, and is then a ranged attack: long range gives Disadvantage. A ranged attack roll, a spell's included, has Disadvantage while an enemy of the attacker that is not Incapacitated stands within 5 feet of it; the log's reasons name the enemy. Overrule it with **Roll with**: Advantage cancels it. An Opportunity Attack is never thrown.
- **Weapons.** A character's sheet can add any of the 38 weapons of the reference document as an attack, filled in from its scores and proficiencies. An attack named after one of them with no properties written ("Glaive", "Longbow") is resolved with that weapon's properties: its reach, its range, and Disadvantage for a Heavy weapon under Strength (or Dexterity) 13. An attack its sheet marks **Uses its mastery**, for a character whose features include Weapon Mastery, has Topple, Push and Graze applied by the VTT (the save, the Prone condition, the push and the damage are in the log). In combat it also keeps Sap, Slow and Vex until they are used or run out, shows them in the tracker (Sapped, Slowed, Vexed), and rolls the next attack with them. **Cleave** and the **Light** weapon's extra attack (with **Nick**) are offered in the attack menu under the weapon: Cleave follows a hit with the weapon this turn, against a creature within 5 feet of the first and in reach, once a turn; the Light extra attack follows the Attack action with a different Light weapon, once a turn, and is a Bonus Action unless one of the two weapons uses Nick. Neither adds a positive ability modifier to the damage (the Two-Weapon Fighting style keeps it for the Light attack), and neither counts against the Attack action's attacks.
- **Unarmed Strike.** Every creature with a Strength score has it in the attack menu after its own actions: a strike for 1 plus its Strength modifier, **Grapple**, **Shove: knock Prone** and **Shove: push 5 ft**. The target saves with the better of Strength and Dexterity; a failure puts Grappled or Prone on its token or moves it a square straight away. A Grappled token has no movement until you take the condition off: the grappled creature escapes with an Athletics or Acrobatics check against the DC the log gave, rolled from **Check**. A monster's Proficiency Bonus comes from its Challenge Rating.
- **Rests.** Right-click a D&D 5e character in the Campaign Roster: **Short rest: spend a Hit Die** rolls one die from its pool, adds its Constitution modifier and heals it (its player has the same choice for their own character), and **Long rest**, which only you have, restores its hit points, all its hit dice and spell slots, ends temporary hit points, takes off one level of exhaustion and clears death saves. Each says what it gave back. A dead character (three failed death saves) gets no Long Rest until you confirm **Raise from the dead**: by the rules a rest does not bring anyone back, so this is for a death undone in your story. A character at 0 Hit Points cannot start a rest: its player is refused, Hit Dice included, and you are asked whether to **Give the rest** all the same. Give a Long Rest character by character, or to the whole party from the adventure's panel, which leaves out the dead and those at 0 Hit Points and names them.
- **Check** rolls an ability check for the acting token on the server: a skill, a bare ability, or the **Hide action**, against the DC you type (or none, to read the total). The bonus is the sheet's total for the skill, the one a stat block lists, or else the ability's modifier; Poisoned and Frightened give Disadvantage; the roll is logged with its verdict. The Hide action is Dexterity (Stealth) against DC 15: a success gives the token the Invisible condition and logs the DC to find it, and either way it is the token's action. Whether there is anywhere to hide is yours to judge, as is ending the condition when the creature is found, attacks or makes noise. The panel shows the token's passive Perception, the number to compare a hider's total against.
- **Prone and other conditions** shape movement: a Prone token crawls (every foot costs a foot more) until **Stand up** on the bar spends half its Speed and takes the condition off; a token that is Grappled, Paralyzed, Petrified, Restrained or Unconscious has no movement and cannot stand; Exhausted takes 5 feet off its Speed (the token carries the condition, not its level).
- **Opportunity Attacks** are offered by the VTT: when the acting token is moved out of the reach of a combatant on the other side, an **Opportunity Attack: attacker on mover** button appears on the bar for whoever controls the attacker (you, for your creatures). It makes one melee attack against the mover as it stood before it left, and spends the attacker's reaction. Sides come from how tokens are marked: players' tokens and **friendly** ones against **hostile** ones; neutral and unmarked tokens are never offered one nor provoke one. Nothing is offered by a creature that cannot act, is Blinded, has spent its reaction or has no melee attack, nor against an Invisible mover. Moving a token yourself on its turn counts as its movement, so take Disengage for it first when a push or a teleport should not provoke. **No action yet** gives the action back.
- **Bonus action used** and **Reaction used** are ticks. A reaction comes back when that combatant's own turn begins. While someone else acts, a player still sees a tick for the reaction of each of their own tokens.
- **End turn** passes to the next combatant, as **Next** in the tracker does. A player can end their own turn with it, so you do not have to.
- **More** opens a panel above the bar with everything else the creature can do: its class features with their uses, **Check**, **Concentrate**, **Inspire** and so on. What cannot wait stays on the bar itself: the death save, **Stand up**, Opportunity Attacks and readied attacks, a concentration being held, **Undo**. A list there of whom to help (**Lay on Hands**, **Preserve Life**, **Bardic Inspiration**) leaves out the dead and the other side.
- **Every hostile creature in the fight is down.** When the last hostile creature of the order is at 0 hit points, the bar tells you, and only you, and offers **End combat** or **Go on**. Nothing ends by itself, and it names a hostile creature still standing on the map outside the fight, such as one you have hidden. A hostile token with no hit points set counts as standing.

The bar records what was spent; it refuses very little. A player cannot move their D&D character while it is at 0 hit points or dead (you can: a body is carried, a spell pushes it), and a move the server refuses costs no movement. Otherwise a token can still be moved further than its movement, and a second action can be recorded over the first. Starting combat, ending a turn and removing the acting combatant each start a fresh turn.

### What the rules leave to you

Every spell and every class, subclass, species and feat feature of the SRD 5.2.1 is either resolved by the server or listed here, with what of it the table plays. The bullets above say how the resolved ones work. A test holds this list against the rules data, so nothing is missing from it.

<!-- left-to-the-table:start (written by backend/src/rules/dnd/__tests__/coverage.test.ts) -->

**Spells the table plays.** Cast from the attack menu, each spends its slot and its action, keeps its concentration and its time, and shows its text in the chat. What it does is yours:

- **Alarm, Antilife Shell, Forbiddance, Globe of Invulnerability, Glyph of Warding, Guards and Wards, Hallow, Magic Circle, Private Sanctum, Symbol, Tiny Hut:** a ward on a place, which acts when someone comes to it.
- **Alter Self:** the form chosen: a Swim Speed, another appearance, or claws, which the player adds to the sheet’s attacks while it lasts.
- **Antimagic Field:** which spells, items and creatures its aura suppresses.
- **Antipathy/Sympathy:** the save each creature of the kind makes as it comes near, over ten days.
- **Arcane Eye:** what the eye sees: the DM moves a token for it, or tells.
- **Arcane Lock, Continual Flame, Control Weather, Create Food and Water, Create or Destroy Water, Creation, Demiplane, Fabricate, Gate, Gentle Repose, Instant Summons, Knock, Magnificent Mansion, Mending, Move Earth, Passwall, Purify Food and Drink, Rope Trick, Secret Chest, Stone Shape:** it makes or changes objects or terrain; the DM redraws the map where it matters.
- **Arcanist’s Magic Aura:** false readings to other divinations.
- **Astral Projection, Phantom Steed, Plane Shift, Teleport, Teleportation Circle, Transport via Plants, Tree Stride, Wind Walk, Word of Recall:** a journey: the DM moves the tokens, or changes the map.
- **Augury, Clairvoyance, Commune, Commune with Nature, Contact Other Plane, Detect Evil and Good, Detect Magic, Detect Poison and Disease, Divination, Find the Path, Find Traps, Identify, Legend Lore, Locate Animals or Plants, Locate Creature, Locate Object, Scrying, Speak with Dead:** what it tells the caster is the DM’s to answer.
- **Awaken:** the creature it wakes: the DM changes its stat block.
- **Clone:** a body for after death.
- **Comprehend Languages, Dream, Illusory Script, Magic Mouth, Message, Sending, Speak with Animals, Speak with Plants, Telepathic Bond, Tongues:** talk, which the table plays.
- **Contingency:** the spell held and the trigger: cast that spell when it comes.
- **Control Water:** its shapes of water, the whirlpool and its damage.
- **Dancing Lights, Daylight, Light:** its light is drawn with the Lights tool or on the token.
- **Darkvision:** the range of sight, set on the token.
- **Detect Thoughts:** the thoughts read and the save against probing.
- **Disguise Self, Hallucinatory Terrain, Major Image, Minor Illusion, Mirage Arcane, Programmed Illusion, Project Image, Seeming, Silent Image:** an illusion, which creatures believe or examine as the table plays it.
- **Druidcraft, Elementalism, Floating Disk, Mage Hand, Prestidigitation, Thaumaturgy, Unseen Servant:** a small effect with no number to work out.
- **Forcecage:** the cage: draw it with the Walls tool; the save to leave it by teleporting.
- **Geas:** the command, the save and the 5d10 damage a day.
- **Glibness:** the 15 in place of a Charisma check’s d20.
- **Heroes’ Feast:** the feast’s 2d10 more Hit Points, its Resistance to Poison and its immunities: on the sheet.
- **Imprisonment:** the save, the prison and how it ends.
- **Jump:** the jump of up to 30 feet for 10 feet of movement.
- **Magic Jar:** whose body the caster is in.
- **Meld into Stone:** where the caster is while in the stone, and the damage when it is destroyed.
- **Nondetection:** hiding from divinations.
- **Planar Ally:** who answers, and its price.
- **Planar Binding:** the save of a creature held for an hour, and its service.
- **Plant Growth:** the overgrown area, where a foot of movement costs four, and the enriched land.
- **Reincarnate:** the new body, its species and the sheet that changes with it.
- **Sequester:** a target out of sight and time until its trigger.
- **Simulacrum:** the copy: the DM places a token with half the Hit Points.
- **Time Stop:** the 1d4 + 1 turns in a row: roll, and run them by hand.
- **Tsunami:** the wall of water, its save and damage each round and the creatures it carries.
- **Water Breathing:** breathing underwater.
- **Water Walk:** walking on liquids.
- **Wish:** the spell it copies is cast from its own row without a slot; any other wish is the DM’s.

**Spells resolved in part.** The server does the rest of each; these are yours:

- **Aid:** the 8 hours it lasts (it ends with a Long Rest).
- **Animal Messenger:** the message and the journey (the save is rolled).
- **Animal Shapes:** a new form for one creature on a later turn.
- **Animate Dead:** whether there are bones or a corpse, and commands beyond what the caster’s player does with the tokens.
- **Animate Objects:** which objects are there to animate.
- **Arcane Hand:** the hand as an object with Hit Points, its Forceful and Grasping Hand, and Interposing Hand’s cover.
- **Arcane Sword:** moving the sword.
- **Aura of Life:** the Hit Point maximum that can’t be reduced, the Hit Point a creature at 0 regains as its turn starts in the aura, and who walks in or out of it after the cast.
- **Barkskin:** the hour it lasts (it ends with a Long Rest).
- **Befuddlement:** the creature that can’t cast spells or understand, and its save every 30 days.
- **Bestow Curse:** a longer curse from a higher slot is kept by the clock; another curse of the DM’s making.
- **Black Tentacles:** the Strength (Athletics) check a Restrained creature takes an action for.
- **Blade Barrier:** the Three-Quarters Cover it provides, its height, and a wall not on a line of squares.
- **Blight:** a Plant creature’s automatic failure, and a plant that is no creature.
- **Blink:** what it sees of the plane it left, and the space within 10 feet it comes back in: it is back where it was, and its token is moved from there.
- **Burning Hands, Fireball, Lightning Bolt:** what it sets alight.
- **Call Lightning:** the storm cloud, the outdoor storm’s extra die, and that a bolt falls under the cloud.
- **Calm Emotions:** the emotions calmed: the Charmed and Frightened conditions it suppresses, or the indifference.
- **Charm Monster, Charm Person:** Advantage on the save when the caster or its allies are fighting it; any damage ends it, not only the caster’s or its allies’.
- **Chill Touch:** nothing the server sees beyond its own healing: a potion written on the sheet by hand.
- **Cloudkill:** the Heavily Obscured area, and the Sphere moving 10 feet away from its caster at the start of each of its turns (the DM moves the zone).
- **Command:** what is dropped, and a command of another word.
- **Compulsion:** the forced movement and the save after it.
- **Confusion:** doing what the d10 says.
- **Conjure Animals:** moving the pack, the Advantage on Strength saves beside it, and which creatures it comes near.
- **Conjure Celestial:** moving the Cylinder, and which creatures it comes over.
- **Conjure Elemental:** the spirit’s place, which creatures come near it, and the save a Restrained creature repeats.
- **Conjure Fey:** the spirit’s place and its teleport.
- **Conjure Minor Elementals:** its Difficult Terrain, and a damage type chosen anew with each attack.
- **Conjure Woodland Beings:** the Disengage action as a Bonus Action.
- **Contagion:** the save against an effect that would cure the Poisoned condition.
- **Counterspell:** against a spell the server does not resolve, or another Counterspell.
- **Create Undead:** whether there are corpses, and renewing its control.
- **Darkness:** the magical Darkness (Darkvision cannot see through it), cast on an object instead, and dispelling light of level 2 or lower.
- **Delayed Blast Fireball:** the bead picked up and thrown.
- **Dimension Door:** a square out of the caster’s sight, named by distance: the DM moves the token.
- **Disintegrate:** the dust, and objects and creations of force.
- **Dispel Evil and Good:** Break Enchantment and Dismissal.
- **Dispel Magic:** a spell on an object or a place, and one the server does not keep.
- **Dissonant Whispers:** the movement away, with the creature’s Reaction.
- **Divine Word:** taking away the token of a creature sent back to its plane.
- **Dominate Beast, Dominate Monster, Dominate Person:** Advantage on the first save when fighting it, and the commands.
- **Earthquake:** the broken Concentration, the fissures and the collapsing structures.
- **Eldritch Blast:** an object as its target.
- **Enhance Ability:** a different ability for each creature: one for all of them here.
- **Enlarge/Reduce:** a space the grown creature fits in.
- **Ensnaring Strike:** another creature’s check to break the vines.
- **Entangle:** the Strength (Athletics) check to break free, which a Restrained creature takes an action for; the Strength (Athletics) check a Restrained creature takes an action for.
- **Enthrall:** the −10 to Perception checks and Passive Perception.
- **Etherealness:** the plane it is on (its token stays), moving through objects, and the damage for returning inside one.
- **Expeditious Retreat:** the Dash of the cast itself is a Bonus Action the caster takes from the turn bar.
- **Eyebite:** waking a sleeper (damage or an action), the Dash away of a Panicked one, and that a creature that saved cannot be targeted again.
- **Faerie Fire, Produce Flame, Shining Smite, Starry Wisp, Sunbeam:** its light.
- **Faithful Hound:** the hound’s place, its bark and what it sees.
- **Fear:** dropping what it holds, the Dash away, and the save it makes when it ends its turn out of line of sight.
- **Feather Fall:** more than one creature falling.
- **Find Familiar:** its senses, a touch spell cast through it, and dismissing it to its pocket.
- **Find Steed:** riding, and sharing spells with it.
- **Finger of Death:** the Zombie a Humanoid it kills rises as: place it from the Creature Library.
- **Fire Storm:** the shape of its ten cubes, and objects set alight.
- **Flame Blade:** its light, and evoking it again.
- **Flaming Sphere:** the sphere’s place on the map, its light and what it sets alight.
- **Flesh to Stone:** Petrified for good after a full minute’s concentration, a Construct’s automatic success, and the Speed of 0 before the third save.
- **Fly:** the fall when it ends in the air.
- **Fog Cloud:** the Heavily Obscured area (its radius grows 20 feet a slot level above 1: the server draws the first 20 feet).
- **Freedom of Movement:** the 5 feet of movement that end a grapple or nonmagical restraints.
- **Freezing Sphere:** the globe kept to be thrown later, and the water it freezes.
- **Gaseous Form:** narrow openings, and what a cloud cannot do.
- **Goodberry:** that a berry feeds a creature for a day.
- **Grease:** standing up from Prone.
- **Greater Restoration:** which reduction or curse to end, when the creature’s sheet does not show it.
- **Guardian of Faith:** the guardian’s place, which creatures come near it, and that it vanishes after 60 damage.
- **Gust of Wind:** the dearer movement against it, and what it blows away.
- **Heat Metal:** whether it is worn or held, and dropping it.
- **Hideous Laughter:** it cannot end the Prone condition on itself while the spell lasts.
- **Holy Aura:** its light, and the save of a Fiend or an Undead that hits a creature in it.
- **Hunter’s Mark:** the Advantage on checks to find the marked creature.
- **Hypnotic Pattern:** another creature shaking it out of its stupor (its Speed of 0 is shown in the reach and the turn bar).
- **Ice Storm:** the Difficult Terrain until the caster’s next turn ends.
- **Incendiary Cloud:** the Heavily Obscured area, and the cloud moving 10 feet at the start of each of its caster’s turns (the DM moves the zone).
- **Insect Plague:** the Lightly Obscured area.
- **Irresistible Dance:** its movement.
- **Levitate:** the height, set on the token.
- **Mage Armor:** donning armor, which ends it.
- **Magic Weapon:** whether the weapon is nonmagical, and moving the spell to another weapon.
- **Mass Suggestion, Suggestion:** the suggested course of activity.
- **Meteor Swarm:** its four points: one area here, and each creature hit once; tick those in the others too.
- **Mind Blank:** divinations and the reading of thoughts.
- **Mind Spike:** knowing where the target is, and that it can’t hide from the caster.
- **Mirror Image:** an attacker with Blindsight.
- **Mislead:** the double, which the caster moves and sees through.
- **Modify Memory:** the memory changed.
- **Moonbeam:** the Dim Light, and a shape-shifted creature reverting to its true form.
- **Pass without Trace:** who walks out of the 30 feet, and tracks.
- **Phantasmal Force:** the illusion, and whether it is dangerous and near enough for its 2d8.
- **Polymorph:** gear that falls away, and an unwilling creature’s knowledge of the form.
- **Prayer of Healing:** the ten minutes of the cast and the once a Long Rest for each creature.
- **Prismatic Wall:** its seven layers and what passing through each does, the Blinded condition within 20 feet of it, the creatures it spares, and destroying it layer by layer.
- **Protection from Evil and Good:** possession, and the Advantage on a new save against an effect already on the creature.
- **Protection from Poison:** the Advantage on saves against the Poisoned condition.
- **Raise Dead:** the −4 to D20 Tests, the time since death and missing parts.
- **Regenerate:** severed parts.
- **Remove Curse:** an item’s curse, which it breaks only the attunement to.
- **Resilient Sphere:** the sphere rolling, and objects.
- **Resurrection:** the −4 to D20 Tests, the time since death and the caster’s own strain.
- **Reverse Gravity:** the fall upward, its damage and holding on.
- **Revivify:** the minute since death.
- **See Invisibility:** seeing into the Ethereal Plane.
- **Shapechange:** a new form on a later turn: cast it again without a slot at the DM’s word.
- **Shillelagh:** letting go of the weapon, which ends it.
- **Silence:** the Deafened condition and the Immunity to Thunder damage inside, and that no spell with a Verbal component can be cast there.
- **Sleep:** shaking a sleeper awake is an action, and a stat block that does not sleep but has no Immunity to Exhaustion.
- **Sleet Storm:** the Heavily Obscured area and the doused flames.
- **Slow:** the limits on actions, reactions and attacks, and the one in four of a spell with Somatic components.
- **Spider Climb:** which surfaces it climbs.
- **Spike Growth:** the Wisdom (Perception or Survival) check to recognize the terrain as hazardous.
- **Spirit Guardians:** the spirits’ appearance.
- **Spiritual Weapon:** the weapon’s place, 20 feet of movement a turn.
- **Stinking Cloud:** the Heavily Obscured area, and that a creature Poisoned this way can take neither an action nor a Bonus Action.
- **Storm of Vengeance:** the lightning, hail, wind and rain of its later turns.
- **Sunburst:** dispelling Darkness in its area.
- **Telekinesis:** where the creature is moved within 30 feet, falling, and objects.
- **Thunderwave:** objects pushed and the boom.
- **True Polymorph:** an object into a creature or a creature into an object, and the change made permanent.
- **True Resurrection:** the time since death and a new body.
- **True Seeing:** illusions, shape-shifters and the Ethereal Plane.
- **Wall of Fire:** the opaque wall blocking sight (draw it with the Walls tool), its height, and a wall not on a line of squares.
- **Wall of Force:** a wall of panels in another shape than a line or a ring, a horizontal or floating wall, pushing a creature it cuts through to one side, and Disintegrate.
- **Wall of Ice:** pushing a creature it cuts through to one side, breaking a section (AC 12, 30 Hit Points) and the sheet of frigid air left behind.
- **Wall of Stone:** the panels’ other shapes (bridges, ramps, battlements), pushing a creature it cuts through to one side and the save to escape an enclosure, breaking a panel, and the wall becoming permanent.
- **Wall of Thorns:** the wall blocking line of sight (draw it with the Walls tool), and 1d8 more of each damage a slot level above 6.
- **Warding Bond:** the bond ending when the two are more than 60 feet apart.
- **Web:** the Lightly Obscured area, the webs collapsing without an anchor, the Strength (Athletics) check to break free, leaving the webs, and the fire that burns them.
- **Wind Wall:** its strong wind on later turns; what the wind keeps out: gases, Small or smaller flying creatures, ordinary projectiles.
- **Zone of Truth:** the truth told.

**Features the table plays.**

- **Druidic (Druid), Thieves’ Cant (Rogue):** a language.
- **Nature’s Sanctuary (Circle of the Land):** the trees, their Half Cover and the Resistance they give.
- **Acrobatic Movement (Monk):** moving along walls and over liquids.
- **Second-Story Work (Thief):** the Climb Speed, and jumping with Dexterity.
- **Use Magic Device (Thief):** attunement, charges and scrolls.
- **Thief’s Reflexes (Thief):** the second turn of the first round: add the token to the order a second time, at Initiative minus 10.
- **Gaze of Two Minds (Invocation):** seeing through another creature’s senses.
- **Investment of the Chain Master (Invocation):** the familiar’s better attacks and speeds.
- **Pact of the Chain (Invocation):** the familiar’s special forms, and its attack in place of the caster’s.
- **Halfling Nimbleness (Halfling):** moving through a larger creature’s space.

**Features resolved in part.**

- **Fast Movement (Barbarian):** losing it in Heavy armor put on later.
- **Intimidating Presence (Path of the Berserker):** whether it sees each creature, and ending it after a minute.
- **Bardic Inspiration (Bard):** a die added to a roll made by hand.
- **Jack of All Trades (Bard):** half the Proficiency Bonus on a skill without proficiency: the sheet’s bonus.
- **Countercharm (Bard):** effects the server rolls no save for.
- **Cutting Words (College of Lore):** damage of save actions, and rolls made by hand.
- **Divine Order (Cleric):** Thaumaturge’s bonus to Arcana and Religion checks.
- **Disciple of Life (Life Domain):** healing the server does not roll.
- **Blessed Healer (Life Domain):** taken once for a spell that heals several creatures.
- **Primal Order (Druid):** Magician’s bonus to Arcana and Nature checks.
- **Wild Shape (Druid):** how long the form lasts, and the forms known.
- **Wild Companion (Druid):** the familiar is placed by casting Find Familiar without a slot, or by the DM.
- **Wild Resurgence (Druid):** a level 1 slot when none is expended.
- **Beast Spells (Druid):** a costly Material component.
- **Fighting Style (Fighter), Fighting Style (Paladin), Fighting Style (Ranger):** Blessed Warrior’s and Druidic Warrior’s cantrips: add them to the sheet.
- **Indomitable (Fighter):** saves rolled by hand, concentration and repeated saves.
- **Monk’s Focus (Monk):** the doubled jump of Step of the Wind.
- **Unarmored Movement (Monk):** losing it in armor put on later.
- **Deflect Attacks (Monk):** the redirect against another creature than the attacker.
- **Heightened Focus (Monk):** moving a creature along with Step of the Wind.
- **Disciplined Survivor (Monk):** the reroll of saves outside a save action.
- **Aura of Protection (Paladin):** death saves, and saves rolled by hand.
- **Abjure Foes (Paladin):** whether the Paladin sees each creature, and what an abjured creature may do on its turn.
- **Aura of Courage (Paladin), Aura of Devotion (Oath of Devotion):** a condition put on by hand.
- **Sacred Weapon (Oath of Devotion):** its light, ending it early, and changing the damage type after the hit.
- **Holy Nimbus (Oath of Devotion):** the sunlight of the aura.
- **Roving (Ranger):** the Climb and Swim Speeds.
- **Nature’s Veil (Ranger):** ending it outside a fight.
- **Hunter’s Prey (Hunter), Defensive Tactics (Hunter):** swapping the option on a rest: the player edits the sheet.
- **Superior Hunter’s Prey (Hunter):** a second creature on the Hunter’s own side.
- **Superior Hunter’s Defense (Hunter):** damage dealt by hand.
- **Reliable Talent (Rogue):** tool checks.
- **Devious Strikes (Rogue):** what a Dazed creature may do on its next turn.
- **Stroke of Luck (Rogue), Dark One’s Own Luck (Fiend Patron):** death saves, concentration saves and saves outside a save action.
- **Fast Hands (Thief):** the Utilize or Magic action as a Bonus Action.
- **Supreme Sneak (Thief):** whether the Thief stays hidden.
- **Quickened Spell (Metamagic):** the limit on other spells that turn.
- **Contact Patron (Warlock):** the answers, which are the DM’s; its save succeeds.
- **Dark One’s Blessing (Fiend Patron):** a creature dropped by a fall or by hand.
- **Devil’s Sight (Invocation):** seeing through magical Darkness.
- **Gift of the Depths (Invocation):** the Swim Speed and breathing underwater.
- **Witch Sight (Invocation), Boon of Truesight:** illusions, and the true form of a shape-shifter.
- **Overchannel (Evoker):** damage on later turns.
- **Stonecunning (Dwarf):** what the Tremorsense finds, and whether it stands on stone.
- **Elven Lineage (Elf), Gnomish Lineage (Gnome), Fiendish Legacy (Tiefling):** the species spell and its casts gained at a later level: write them on the sheet.
- **Trance (Elf):** the Long Rest of 4 hours.
- **Giant Ancestry (Goliath):** Stone’s Endurance against damage that is no attack’s.
- **Powerful Build (Goliath):** the weight it carries.
- **Naturally Stealthy (Halfling):** whether a larger creature hides it: the Hide roll is the server’s.
- **Magic Initiate:** changing the spell on a new level: on the sheet.
- **Grappler:** Fast Wrestler.
- **Boon of Fate:** the saves of a save action.
- **Boon of the Night Spirit:** the Resistances in Dim Light or Darkness: Shadowy Form.

<!-- left-to-the-table:end -->

## The Tactical View

The **Tactical view** button at the top of the map draws the current map on a diamond grid, seen from an angle, with each square raised to its height. Your map picture is laid over the tops of the tiles, so any map you already have works. **Top-down view** switches back. Each person chooses their own view.

- Turn the view a quarter turn at a time with the arrow buttons or **Q** and **E**. Zoom with the wheel, drag to pan.
- Tokens are picked up and put down with a click, as in the top-down view, and the move reaches everyone in either view.
- A token with a figure stands upright on its square, turned to you, and shows its front or its back by the way it faces on the map. It turns to where it walks and keeps that facing; a creature on more than one square stands as much taller. A token without a figure keeps its round picture, on a small stand.
- **Monsters stand as figures by themselves.** An NPC token with no figure and no picture of its own is drawn as what it is called: each of the 330 creatures of the SRD 5.2.1 has a drawn figure, and one of your own is drawn by what its name says ("Goblin Cook", "Wolf 3") or, for you alone, by the type in its stat block. For a creature the players do not see drawn, **Edit Token** says so, and **Show players this one** gives it to them. For any other drawing, press **Give it a figure** and **Choose a creature**: search the 330, pick one and save, and everyone who sees the token sees that figure, whatever the token is called. A drawing can tell players what a creature is, so it is sent only when you chose it for that token. The forms of the Creature Library and of the token templates have the same choice, and tokens placed from them stand as it. Give the token a figure or a picture and that stands instead, or choose **Use a round marker** beside its figure in **Edit Token**. Players see it only by the name they are sent: a creature whose identity you obscured is a question mark to them, chosen figure or not, and one you renamed "Hooded Stranger" is a round marker until you choose its figure.
- A moved token walks there square by square on everyone's screen, or jumps for whoever has motion reduced.
- **Fights are shown** on every screen as the server resolves them: the attacker turns and acts, the blow or spell travels, the target reacts, and the damage, **Miss**, **Saved**, healing or new condition appears over it. Each player is shown no more than they could see: nothing of a hidden attacker or target, and nothing at all of a roll you keep secret. The amounts are those the dice log tells everyone. Hit points you change by hand show as a number to those who may see that creature's hit points. A breath weapon in a stat block is drawn over the squares its text names ("15-foot Cone"), and where everyone in them saves it takes in every creature there (see [What Combat Reads From an Action](#what-combat-reads-from-an-action)).
- Nothing waits for a motion. **Undo** also stops what is still being shown.
- Water, campfires, lamps, banners and spell areas move a little. After a minute without the pointer or a key everything comes to rest until you are back, which saves a laptop's battery.
- **Motion on the map** (the wind icon in the toolbar, or **Appearance** on the profile page) is each person's own: **Full**, **Reduced** or **Off**. A system set to reduce motion never gets more than **Reduced**.
- Over each token's head are its hit point bar, its name and its conditions, by the same rules as in the top-down view: players see a creature's hit points only when you show its bar, and an obscured token as an unknown creature. On a small board, names appear for the token whose turn it is and the one you point at.
- Names keep off each other: one that would cover another is raised on a thin line, and where there is no room for that it is left out until you point at its token.
- Click a token anywhere on its body, not only its square. While you carry a token, a click on another creature's body attacks it; to put yours down on the square behind that body, choose **Move here instead** in the attack menu.
- **The token menu.** Right-click a token, or hold a finger on it, for the same entries as in the top-down view (**Edit Token**, **Roll...**, **Add to Initiative** while it is not in the order, **Duplicate Token**, **Hide from Players**, **Remove from Map** and the rest). In place of **Rotate Left** and **Rotate Right**, which turn the flat picture, it has **Turn to face** with **North**, **East**, **South** and **West**, laid out as they lie on your screen. It also has hit point buttons, **Conditions**, **Speed**, and an entry to attack the token with the creature whose turn it is. A player's menu has hit points, conditions, facing, the sheet and rolls for a token they control, and only attacks for the others.
- **From the keyboard.** Press **Tab** until a token's name appears at the bottom of the map, choose a token with the arrow keys, and press **Enter** for its menu. The arrow keys move through the menu, and **Esc** closes it and takes you back to the token.
- The grid button hides or shows the grid lines.
- The button that switches to the other view is the last one in the map's toolbar, in both views; on a narrow screen it shows only its icon.
- **Giving a token its figure.** **Figure** in the token editor, the creature form and the token template form opens a dialog with two ways: **Upload a picture** (a PNG or WebP with a clear background, a front and, if you have one, a back, with the feet and the size set by hand) and **Make a character** (build, species features, face and hair, clothes, armor and what each hand holds, in any colors). A token placed from a creature or a template stands as that creature or template does. [Your character's figure](PLAYER_GUIDE.md#your-characters-figure) in the Player Guide goes through both ways.
- **A player's figure belongs to their character.** The player sets it on the character, from the roster or the sheet, and every token of the character changes with it; so can you, for any character of the campaign. A new token of the character starts with it. A figure you set on the token itself, in the token editor, changes that token only, and lasts until the character's own figure changes. A D&D 5e character built by the campaign's rules starts with a figure suggested by its sheet.

**Fog, light, walls and doors.** Players may use the tactical view on every map, and it hides from them what the top-down view hides: a square under fog, or one they have never seen on a map with dynamic lighting, is plain darkness without its height, ground, scenery or creatures; a remembered one is dim and shows no creature; a seen one is as bright as its light. A house or boulder that is itself in sight is shown whole. You see everything. Where fog hides a square from players, you see it tinted dark (not while you build or change heights).

- **Preview Player View** is under the toolbar here, and in it in the top-down view, on a map with fog or lighting. The choice stays when you switch views, and is set aside while you build or change heights.
- **The walls you drew stand as real walls** of timber and plaster, stone, brick, planks, rock or a palisade, with doors and windows set in them: a door is closed, open (with the leaf swung out) or locked (with a red lock). Walls behind a room stand full height, and those before it are cut low so that you see inside; turn the camera and they change places. A wall in the open is half as high. One that would hide a creature, a door or the square you point at is cut low as well. You see all of them; players see those beside squares they know, and of a door out of their sight only that there is one. Walls drawn over a map's picture stay **discreet**, low see-through screens, unless you choose a material; with dynamic lighting on, players do not see discreet walls, only the doors in sight. Choose what walls are made of under [Building a scene](#building-a-scene). Click a door to open or close it. Draw walls, doors and windows, and lock a door, under **Walls** in **Build** (see [Building a scene](#building-a-scene)); they are the same walls as in the top-down view.
- On a map with dynamic lighting and **Global Illumination** off, your light sources colour the ground round them. **A lamp post, standing torch, campfire or candles from the scenery give real light while Gives light is ticked on the piece**, with the reach the rules give: a lamp 15 feet bright and 30 more dim, a torch or campfire 20 and 20, candles 5 and 5. The light moves with the piece, goes out when you untick it or remove the piece, and comes back with undo. It is not in the list of light sources of the top-down view, but lights that view too.
- A token's reach, and the hints, say nothing of squares the player does not know: they are counted as open ground, level with the nearest known square. A player who steps into an unseen pit is not made to fall; that is yours to settle.
- An area effect a player aims catches the creatures that player sees. Add any hidden ones yourself.

**What the server holds back.** What fog hides from a player is not sent to them, so reading what their browser receives does not find it: the creatures standing there, and the heights, ground, scenery, walls, lights and spell areas of squares you have not revealed. It is sent the moment you reveal the square, and taken back when you cover it. On a map with dynamic lighting, creatures a player cannot see are not sent either. What still arrives: the map's **picture**, whole, as it is one image; with dynamic lighting on, every wall and every light that is on, fog or no fog, and, where there is no fog, all heights, ground and scenery. The turn order, the dice log and the chat name no creature a player is not sent. [What players' browsers receive](#what-players-browsers-receive) has the whole list.

**What it does not do yet.** Placing free light sources, drawing fog, and the ruler are in the top-down view only. The plan is in [TACTICAL_MODE.md](TACTICAL_MODE.md).

### Shaping the ground

In the tactical view you have a second row of buttons for the height of each square, from 0 (the ground) to 32.

- **Raise squares** and **Lower squares** change a square by one step. Click a square, or drag across several; each square a drag crosses changes once, however long the pointer rests on it. Drag over the same squares again to go a step further. Lowering a square at height 0 digs a hole: the whole map goes up 4 steps first, keeping its shape, and the square goes down from there, so the ground around the hole is then at 4. It does nothing when a square is already higher than 28.
- **Set squares to a height** gives every square you touch the height in the number box beside it, which is the quick way to lay a plateau or a floor.
- **Mark Difficult Terrain** paints squares where every foot of movement costs a foot more: rubble, undergrowth, shallow water. Marked squares are tinted brown, the reach of a token shrinks across them, and the hint counts the extra feet. Start a stroke on a marked square to clear instead. A creature larger than a square is slowed when any square under it is marked, and a Prone creature crawling through pays for both.
- **Undo height edit** (or **Ctrl+Z** while a brush is on) takes back the last stroke, up to 50 strokes. **Flatten the whole map** puts every square back to 0, and can be undone too; it leaves Difficult Terrain as marked.
- While a brush is on, the left button paints, so drag with the **right button** to move the map. Click the brush again to put it away and go back to moving tokens.

Each stroke is saved when you release the button and reaches everyone at once. Heights stay with the map: they follow its squares when you resize it, and travel with a campaign export.

### Building a scene

**From blank to a playable scene in five steps:**

1. **Map Library** > **Create Map**, and under **Start from** choose **Blank ground** or **A ready scene**. Show the map, switch to the tactical view and press **Build**.
2. **Ground**: paint a road, a floor or a river with a wide brush.
3. **Scenery**: put down the houses, tick **Its inside is a room** on the ones the party may enter, and furnish them. Then use the **scatter** button for trees, rocks and grass over the rest.
4. **Walls**: drag out rooms and click doors into them. For a night scene, tick **Gives light** on the lamps, turn on dynamic lighting for the map and turn **Global Illumination** off.
5. Press **Esc**, raise a hill with the height buttons if you want one, and put down the tokens.

**Build** in the tactical view's toolbar opens a panel to paint ground and place scenery, on a map with a picture or without one. Only the DM can build. Every change is saved at once and everyone on the map sees it, in both views.

- **Ground**: pick one of ten grounds and drag over squares, with a brush of 1, 2, 3 or 5 squares, or use the paint bucket to change every joined square of one ground. Neighbouring grounds blend into each other, and raised squares get sides of earth, rock or wood to match. **None** shows your map's picture again.
- **Scenery**: pick a piece from **Nature**, **Buildings**, **Street** or **Indoors** and click a square. A pale copy shows where it will stand; press **R** to turn it. Set its **Size**, and its **Colour** where it has one. **Stone wall** and **Wooden fence** are laid along a drag and join at the corners. A map holds up to 1000 pieces.
- **Scatter** (the seedling button) strews **Trees**, **Rocks** or **Grass** over the squares you drag across, thinly or thickly, each piece of its own size and turn. Squares in use, water and lava stay as they are.
- **Its inside is a room**, on a house or a tower, gives it a floor, walls and a door in place of a solid block. Its roof comes off for whoever sees a creature inside, and for you while you build (tick **Roofs** to see them). Moving, turning or removing the house takes its walls and doors along; furniture stays, so to move a furnished house copy it as an area.
- **Walls**: drag out a **Room** or a **Wall** along the lines of the squares; click to put a **Door**, a **Locked** door or a **Window** in a wall; **Erase** what you click. These are the map's own walls, the same in the top-down view.
- **What walls are made of**: under **Walls**, pick a picture (**Plaster**, **Stone**, **Brick**, **Planks**, **Rock**, **Palisade** or the see-through **Discreet**) and the walls and doors you draw next are made of it. To change walls that are there, press **Material** and click them or drag over them. **The whole map's walls** sets every wall that has nothing of its own; at **By the ground beside**, wooden floors get plaster, stone floors stone, rock faces rock and open ground planks.
- **Round the map**: under **Ground**, choose **Meadow haze**, **Sand haze**, **Snow haze**, **Open sea**, **Dark stone** or **Nothing** for the edge of the map to fade into; left alone, it follows the ground at the edge. While a player does not know the whole map, one you left alone is plain darkness on their screen, so that it tells nothing of hidden squares; one you chose shows as it is.
- **Stamps**: drag over an area, then **Copy** it (**Ctrl+C**) and click where it should go, pressing **R** to turn it; **Clear** it (**Delete**); or give it a name and **Save** it as a stamp. An area takes its ground, heights, scenery, walls and doors with it, as far as they lie wholly inside; creatures and free light sources stay. Stamps are kept in the campaign, up to 50, for all its maps, and travel with a campaign export. Players never see them.
- **The arrow button** chooses a piece already on the map. Drag the piece to another square, or use **Turn** (**R**), **Remove** (**Delete**) and the settings.
- **Nobody can walk through it** makes the squares under a piece impassable, just like the squares you mark yourself. It is ticked at first for pieces that would block the way. Moving or removing the piece opens only the squares it closed; those you marked by hand stay marked.
- **Undo** and **Redo** (**Ctrl+Z**, **Ctrl+Shift+Z**) go back up to 50 changes, walls and lights included.
- The left button builds, so drag with the **right button** to move the map. On a touch screen, one finger builds and **two fingers** move and zoom the map. **Esc** closes the panel.

A piece turns pale while a token stands behind it.

**Scenery in the rules.** While **Scenery counts in the rules** is ticked at the bottom of the panel, what you built does what it looks like:

- **Cover.** Barrels, crates, tables, fences, carts, wells, low rocks and most trees give half cover; an oak, a statue or a ruin three-quarters; a house, a tower, a boulder, a wall or a bookshelf total cover to what is wholly behind it. Walls and doors you drew that are shut or locked give total cover, a window three-quarters (a shot through it is possible, and most of the creature is behind the wall), an open door none. Hints, attacks and saves name the cause: "half cover: barrel".
- **What total cover stops.** Weapon attacks, melee ones included; spells with a target, healing and helping ones too; a touch such as Lay on Hands; and Opportunity Attacks. The refusal says who is behind total cover, and behind what.
- **Areas of effect.** An area does not reach a creature wholly covered from the point it starts at, and the log says who was spared: "Goblin is out of the area: total cover (wall)". It counts from the square a Sphere, Cube or Cylinder is put on, and from the caster for the others and for an Emanation; an area that stays, such as Moonbeam, from its middle. An area cannot be put on a square its caster has no clear path to. A spell that spreads around corners (Fireball does not, by the 2024 rules) is yours to widen by hand.
- **To overrule it,** untick **Scenery counts in the rules** for the moment, open the door, or set the hit points by hand; for one piece of scenery, change its **Gives cover**.
- **Height counts.** A piece covers only what it rises in front of. A giant, or an archer on a cliff, shoots over a table that covers the same goblin from the ground.
- **Sight and light.** On a map with dynamic lighting, houses, towers, boulders, stone walls and bookshelves block both, in either view, for an eye no higher than their top.
- **Difficult Terrain.** Undergrowth, rubble and furniture cost a foot more for each foot in the reach the view shows, which also goes round walls and shut doors. The reach stays a guide.
- **For one piece**, **Gives cover** and **Blocks sight** change what its kind does. A piece told to give more cover than its height allows counts as tall enough.

The switch is on for maps you create blank or from a ready scene, and **off for every map from before**, so that no scene changes its rules under you; tick it when you want them. On a map where it is off, walls and doors stop sight, light and nothing else: attacks, spells and areas go through them, as they always did, and what is behind total cover is yours to say. It is one switch for the whole map, and works over a picture too, for the walls drawn on it. Lights with **Gives light** burn either way.

**Left to you:** a creature that hides or squeezes behind a piece; light under a bridge or through leaves; raised ground, which gives cover but does not darken a lit map behind it. A piece the players cannot see (in the fog, or in the dark) still gives its cover, and the message then does not say what gave it, nor does it name a creature you have hidden. A player's own hint knows only what that player knows, so it can promise less cover than the attack then meets.

A token on a bridge or on stairs stands at the height of its square. Players on a map with fog see the scene only where the fog is lifted, like a map's picture; like the picture, it is sent to their browser whole.

### How far a token can move

The tactical view shows where a token can go this turn, by the D&D rules of movement.

**Where the speed comes from.** A token made from a creature uses the walking speed in its stat block. For any other token, or to change it, **right-click** the token, choose **Speed** in its menu and enter it in feet. A token placed from a D&D character's sheet takes the sheet's speed as it is placed; change it here if the sheet's changes later. **Use stat block** or **Clear** in the same form takes your number away again. A token with no speed shows no reach and moves as freely as it always did.

**What you see.** Point at the token, or pick it up, and the squares it can stop on are tinted blue. While you carry it, the way to the square under the pointer is drawn darker and the hint counts the feet, such as "20 of 30 ft".

**How the feet are counted.**

- A square is the map's scale, 5 feet unless you set another. A token moves in eight directions, and a diagonal costs what the map's diagonal setting says: one square every time, or alternately one and two.
- One height step is half a square (2.5 feet). A rise or drop of one step between neighbouring squares is a slope or a stair and costs nothing extra.
- A larger rise is a climb, and each foot climbed costs a foot more: a ledge 10 feet up costs 5 feet for the square and 10 for the climb.
- A drop of less than 10 feet is climbed down at the same price. A drop of 10 feet or more is jumped: it costs nothing extra, and the hint warns of the fall and its damage, such as "falls 10 ft (1d6)". Putting the token down there resolves the fall: the server rolls the damage (1d6 Bludgeoning for every 10 feet, at most 20d6), takes it from the token's or the character's hit points through any resistance or immunity, gives the token the **Prone** condition unless it took no damage, and puts the roll in the dice log.
- A token moves through others of its own side and round the rest (hostile tokens are one side, everyone else the other), and stops on no occupied square. A downed token holds no square.
- In a fight, spells count too: Haste doubles the Speed and Slow halves it; Difficult Terrain from a spell's area (Spike Growth, Web…) costs a foot more for each foot, Spirit Guardians doubles each foot for a creature it affects, and nobody moves into a square of Wall of Force, Stone or Ice (see **Spells and movement**).

The reach is a guide, not a lock: a token can still be put down outside it, on a square tinted amber, where the hint says "out of reach". Players see the reach of any token that has a speed, worked out from the tokens they can see. Climbing and flying speeds are not counted yet.

### Distance and cover

Pick a token up and carry it over another token, and the tactical view measures from where the carried token **stands** to the one under the pointer. A dashed line joins the two, and the hint reads, for example, "40 ft to Knight, half cover (+2 AC)". Press **Esc** to put the token back without moving it.

- **Distance** counts the squares between the two tokens' nearest edges, by the map's diagonal setting. If one stands much higher than the other, the difference in height is used when it is the greater.
- **Cover** comes from the ground between them. A creature stands two height steps tall for each square of its size, and the view looks from the top of the attacker at four heights on the target: none hidden is no cover, one or two is half cover, three is three-quarters cover, and all four is total cover, which the rules say cannot be targeted. Another creature standing on the line gives at least half cover. The line is green for no cover, amber for some, red for total.
- **Scenery and walls** count where the map's [scenery counts in the rules](#building-a-scene), and the hint names what gives the cover: "30 ft to Goblin, half cover: barrel (+2 AC)".
- High ground matters: an archer on a tower sees over a wall that hides the target from the ground, and the creatures below have cover from the tower's own edge.

On a map where the scenery does not count, only tile heights and creatures give cover, not the walls you drew: tick the switch in **Build** if they should. An attack made through the attack menu adds the bonus to Armor Class by itself; for one you roll by hand, add it yourself.

### Making an attack

While you carry a token over the board, **click another creature** (a right click does the same) to have the carried one attack it. In a fight you need not pick anything up: right-click the target and choose **Attack or cast with** the creature whose turn it is. A creature of yours that the players cannot see where you pick it up is not shown to them while you point with it, only once you put it down in their sight. **Other actions…** in the attack menu opens the target's own menu. A menu lists the attacks the VTT can roll for it: the attacks on its character sheet, or the actions of its stat block that say how they hit and what they deal. A character's cantrips and prepared spells that make a spell attack, such as Fire Bolt, are listed too, when the spell is one of the 339 in the SRD 5.2.1 and the sheet has a spell attack bonus; a cantrip's damage grows with the character's level. Choose one and the VTT does the rest by the D&D rules:

- It refuses an attack that cannot be made: the target out of reach or range, behind total cover, or an attacker whose conditions stop it acting.
- It rolls the d20 with what both creatures' conditions give, **Disadvantage** at long range, and the target's cover added to its Armor Class. **Roll with** adds Advantage or Disadvantage for anything the VTT cannot see, such as a Help action.
- On a hit it rolls the damage, doubles the dice on a critical hit, applies the target's resistances, vulnerabilities and immunities, and takes the result from its hit points, temporary ones first.
- The roll and its outcome go to the dice log for everyone. An attack by or against a token hidden from players is logged for you alone.
- If it is the attacker's turn and its action is unspent, the turn bar marks the action as **Attack**.

The attacker stays where it stood. The target needs an Armor Class, from its sheet or its stat block. You can attack with any token; a player only with their own. The VTT makes one attack roll at a time, so Multiattack is each attack in turn.

**What a character's features give its turn.** The VTT reads the features written on a D&D character's sheet. On the character's own turn the turn bar counts its attacks with the Attack action, such as **Attack 1 of 2**: a character has one attack, two with **Extra Attack**, three with **Two Extra Attacks** and four with **Three Extra Attacks**, and a player's attack past that is refused. You can always go past it. **Features** on the turn bar lists the features the character uses with a Bonus Action or a Reaction (Second Wind, Cunning Action, Rage, Uncanny Dodge and the like), each with its rule in full and a **Use** button that marks the bonus action or reaction as spent. The feature's effect itself is still applied by hand: the VTT shows the rule and spends the cost. A feature is found by its wording on the sheet ("As a Bonus Action…", "take a Reaction…"), so one typed in by hand works the same way if it is worded like the rules.

**Saving throws.** The same menu lists the actions and spells that call for a saving throw, such as a breath weapon or Fireball, with the DC, the damage and the area. Choose one and the VTT rolls the damage, rolls the target's save with its conditions (and its cover, on a Dexterity save), and takes the full damage, half or none from its hit points. A creature's save bonus comes from its sheet, or from its stat block's saving throws or ability scores.

**Areas.** An effect with an area is aimed at the creature you right-clicked. Point at it in the menu and the squares it covers are tinted on the board, and the menu names the creatures it catches (the dead are left out unless **Count the dead too** is ticked); choosing it rolls a save for every one of them from the one damage roll. The squares shown are the ones a lasting area then covers:

- A **Sphere** or **Cylinder** is centred on the creature aimed at, so Fireball catches whoever stands within its radius of that creature, friends and the caster included.
- A **Cone** or **Line** starts at the caster and points at the creature aimed at. A cone is as wide as it is long; a line is one square wide.
- A **Cube** is placed around the creature aimed at. One an even number of squares wide (Web's 20 feet) has no middle square, and reaches one square further left and up. A Cube that starts at its caster (Thunderwave) is laid against the caster, on the side aimed at.
- An **Emanation** spreads from the caster's own edges.

Heights are not counted for areas, and object tokens are never caught. To aim a sphere at an empty spot, or to leave someone out, resolve it against each creature in turn or adjust hit points by hand. The choices of a spell of level 1 or higher list each level the caster still has a spell slot at: pick one to cast with that slot, which is then marked as used on the character sheet, and a higher slot adds the dice the spell says it does. A spell with no slot left cannot be cast from the menu. Nothing here stops you changing hit points by hand afterwards.

**Dying.** A hit made through the VTT on a character already at 0 hit points marks a failed death save on its sheet, two for a critical hit, and a hit that drops a character to 0 clears its death saves to start afresh. On that character's turn the turn bar shows **Death save** to you and to its player: the VTT rolls the d20, marks the success or failure (a 1 is two failures), and on a 20 puts the character back up with 1 hit point. It is one save each turn; a player's second is refused, and you may roll another. Three successes make it Stable and three failures kill it, and the button then rolls no more. An ally can make it Stable too, with **Give first aid** (see **First aid** above). A Stable character that takes damage starts its death saves again. While a character is at 0 the server treats it as **Unconscious**, without the condition on its token: it cannot attack or cast, its movement is 0 and the turn bar says **Unconscious**; attacks against it have Advantage, a hit from within 5 feet is a Critical Hit (so two failures), and it fails Strength and Dexterity saves. Healing through a spell or a feature clears its death saves; if you raise its hit points by hand from the roster, reset them on the sheet. The Prone condition it falls with and what it drops are yours to apply once it is back up. A monster at 0 hit points is dead: the areas spells leave roll nothing more for it. Creatures without a character sheet make no death saves.

## Fog of War

Fog of war covers your map and lets you reveal it a piece at a time, so players discover a dungeon room by room instead of seeing the whole floor plan at once. You control it by hand — nothing is revealed until you say so.

**Under fog, players' screens show nothing at all**: not the map artwork, not the tokens standing there, not the walls, doors or light glows. The one exception is a player's own token, which is always drawn wherever it stands. You see fogged areas as a translucent tint instead, so you can keep working under it. Fog hides things on the screen; it does not keep them from the player's browser. [What players' browsers receive](#what-players-browsers-receive) below says exactly what does reach it.

> 💡 **Fog of war and dynamic lighting are two different things.** Fog is manual: you decide what has been revealed, and it stays revealed. Dynamic lighting (the next section) is automatic and depends on where each character is standing and what walls block their view. You can use either on its own, or both together.

### Turning Fog On or Off

Fog is a per-map setting, and **a new map starts with it off**. Tick **Fog of war on this map** at the top of the **Fog of War** panel, or the **Fog of War** box in **Edit Map**, to turn it on; the map is fully covered until you reveal something. Untick it to switch fog off for that map: players see the whole map at once (dynamic lighting, if on, still applies). What you had revealed is kept, so turning fog back on shows the same areas as before.

Maps made before this setting existed have fog on, exactly as they always did.

### Revealing and Hiding

Open the **Fog of War** panel, one of the DM tool panels stacked at the top right of the map (each starts folded; click its title to open it, or Tab to the title and press Enter or Space, and drag the bar above them to move the stack anywhere on the map; double-click the bar to put it back in the corner. The stack stays on the map when the window or the side panels change its size, and a stack taller than the room left scrolls, stopping above the turn bar), then pick a mode:

- **Reveal** — drag a box over the map to show that area to players
- **Hide** — drag a box to cover an area back up

**Drag a box over the area you want.** The selection snaps to whole grid squares as you drag, and the size is shown in the middle of the box as you go — so you can drag exactly `4 × 7` and get exactly those 28 squares. Release to apply.

To toggle a single square, just click it without dragging. Before you start a drag, the square under your cursor is outlined, so you always know which one a click would take.

*GIF pending — Dragging a fog reveal box across a corridor.*

Some details worth knowing:

- **Drag in any direction.** Right-to-left and bottom-to-top work exactly like dragging forward.
- **Cancel a drag** with **Esc**, or by right-dragging (which pans the map instead). Neither reveals anything.
- **Dragging off the edge is fine** — the box clamps to the map.
- Only the DM sees the fog controls and the selection box. Players just see areas appear.

### Revealing or Hiding Everything

The panel's **Reveal all** and **Hide all** buttons apply to the entire map. Both ask for a second click (**Confirm?**), since they are hard to undo by hand — **Hide all** is the quick way to reset a map you have finished exploring, ready for next time.

### Fog and Tokens

A token standing in an unrevealed area is hidden from players entirely, even if the token itself is set to visible. That is what makes fog useful for staging: you can place a room full of monsters in advance and your players will not see them until you reveal the square they are standing in.

**Entirely** means the details panel too. Pointing at an unrevealed square tells a player nothing — no name, no picture, no hit points, no conditions. A player's own token is the one exception, and is always shown to them wherever it stands.

A creature under fog is not sent to players' browsers at all, so there is nothing there for a determined player to find. It appears the moment you reveal its square, and is gone the moment you cover it again. When it walks out of the fog it simply appears, with no line showing where it came from. **The turn order, the dice log and the chat keep to it too,** as they do for a creature out of sight on a map with dynamic lighting: a player who is not sent a creature does not find it in the initiative, is not told that it is its turn, and is not sent the lines that name it, then or later in the history. When it strikes somebody the player can see, that one line comes as an *Unknown creature*'s, and so does a roll you make for it by hand; a question put to their character speaks of *an unseen creature*. What you type in the chat yourself is sent as you wrote it.

What a player may do goes by the same line. They cannot attack or target a creature under fog, and are told no more than if it were not on the map, and they are not offered an opportunity attack on one that leaves from under it. You can act on any creature. The rules themselves (cover, impassable squares, the creatures an area catches as they walk into it) go by the whole map, so a player may now and then meet a result they cannot see the reason for: that is yours to explain, or not.

### What players' browsers receive

A determined player can read what their browser was sent, with the browser's developer tools, even where their screen shows nothing. For the map you are showing, each player and spectator receives:

| What | What they receive |
|---|---|
| **The map picture** | The whole picture, fogged areas included. |
| **Tokens** | Their own, and every token on the plane they are on that is not **hidden** and stands on a revealed square (the square under its middle). Without fog of war, wherever it stands. With dynamic lighting on, only the tokens their own characters can see; with both, only where the fog is clear and they can see it. Never your token notes or stat blocks, a creature's hit points only when its HP bar is on, and an obscured token only as a shape. |
| **Heights, ground and scenery** | On a map with fog of war, those of the squares you have revealed, and of the square each of their own tokens stands on; a piece of scenery when any square it stands on is one of those. Without fog of war, all of them, dynamic lighting or not. A map built only of ground and scenery has no picture, so under fog nothing of it is given away. |
| **Walls, windows and doors** | With dynamic lighting on, every one, fog or no fog, because their browser works out what their characters can see from them. With fog of war alone, only the stretches of wall beside a square they know, and the doors beside one. With neither, every one. Each door arrives open or closed. A **locked** door arrives as an ordinary closed door, so the lock is not given away, and locking or unlocking a closed door sends them nothing at all, whether you change one door or a whole selection with **Change type**; a player who tries it is told it is locked. |
| **Lights** | Every light that is on: where it is, how far it reaches and its colour; with fog of war and no dynamic lighting, only those on squares they know. A light you have switched off is not sent until you switch it on, and adding, moving or deleting one that is off sends them nothing at all, **Clear All** included when every light left is off. |
| **Turn order, dice log and chat** | The combatants among the tokens they are sent, and the party's wherever it stands. A line of the fight that names any other creature is not sent to them. |
| **Fog** | Only which squares are revealed to them. |
| **Spell areas** | On a map with fog of war, the squares of an area that they know, an aura while they can see who it surrounds, and the whole of what their own character cast. Without fog of war, every one. |

With dynamic lighting on, a change to a wall, door or light also sends each player the tokens their characters can now see. A change that sends them nothing in the table above, such as locking a closed door, does not, so nothing reaches their browser to say that anything happened.

A map you have prepared but not switched to sends them nothing at all. So, for anything that must stay secret:

- a creature or object: leave it under fog, or set its token **hidden**; either keeps its name out of the turn order and the dice log;
- a whole area drawn in the map's picture: keep it on a separate map until the party gets there, since a map's picture arrives whole (an area built of ground and scenery is safe under fog);
- a lit room: switch its lights off until it matters.

---

## Walls & Dynamic Lighting

Walls define the physical boundaries of your map — they block line of sight and control what players can see through dynamic lighting. Dynamic lighting makes every player's view depend on where their character is standing, creating genuine exploration tension.

### The Wall Drawing Tool

Open the **Walls** panel, one of the DM tool panels stacked at the top right of the map. While a wall, fog or light tool is up, the right mouse button pans the map and no right-click menu opens; press **Esc** to put the tool away first. The panel has six tool modes:

- **Draw** — Click to place wall endpoints; click again to extend the polyline; double-click to finish. Each pair of consecutive points creates a wall segment.
- **Select** — Click a wall segment to select it and change its type or delete it. Click an endpoint to select it; drag an endpoint to move it (all connected segments move together). Click **Merge point** to remove a bend point and join two segments into one.
- **Split** — Click on a wall segment to add a midpoint, splitting it into two segments.
- **Erase** — Click and drag to brush-erase wall segments.
- **Polygon** — Click to place corners of a room; click near the starting point to close the shape and create all wall segments at once.
- **Brush** — Paint over the map to trace walls; the brush stroke is automatically simplified into straight wall segments. With **Snap to grid** enabled, segments align perfectly to grid intersections.

Wall types are selected from the **Draw type** buttons in the Walls panel:

| Type | Color | Blocks Vision | Notes |
|------|-------|---------------|-------|
| Wall | Orange (customizable) | Yes | Standard blocking wall |
| Door (Closed) | Purple | Yes | Clickable to open |
| Door (Open) | Green | No | Click to close |
| Door (Locked) | Red | Yes | Players cannot open it until you unlock it |
| Window | Blue | No | Transparent to light |

**Colour, snapping and clearing.** The **Wall color** swatches, and the colour box beside them, set the colour walls are drawn in on your screen. **Snap to grid** pulls new points onto the grid, and **Snap to endpoint** pulls them onto the nearest existing wall end; the second is available only while the first is off. **Clear all** deletes every wall on the map, after a second click on **Confirm clear all?**.

**Locking and unlocking a door.** Right-click a door on the map, with no wall, fog or light tool in use, for its menu: **Open Door** or **Close Door**, and for you **Lock Door** or **Unlock Door**. **Change type** in the Walls panel's **Select** mode does the same for every wall selected. Players get the same menu for the doors they are offered, without the lock. A locked door reaches their browser as an ordinary closed door, so it looks like any other until they try to open it and are told it is locked.

Walls and lights can sit past the edge of the map, up to 500 grid squares beyond it, which is far more room than any drawing or imported map needs. One placed further out than that is refused with a message. Walls already further out, from before version 1.5.1, are kept and still save with the rest; only moving one of them somewhere still that far out is refused.

### Polygon Drawing Mode

The **Polygon** tool lets you draw complex wall shapes by clicking corners:

1. Select **Polygon** mode from the Walls panel
2. Click to place each corner point — a preview line follows your cursor
3. To close the shape, click near your starting point (within the snap radius) — all edges are committed as wall segments in one action
4. Press **Escape** to cancel the polygon without placing any walls
5. Press **Ctrl+Z** to remove the last point while drawing

Polygon mode is great for tracing irregular room shapes without drawing each wall segment individually.

### Brush Drawing Mode

The **Brush** tool lets you paint over the map to quickly trace walls:

1. Select **Brush** mode from the Walls panel
2. Adjust the **Brush size** slider as needed
3. Click and drag over the map where walls should be
4. On release, the brush stroke is simplified into straight wall segments using Douglas-Peucker line simplification

**Tips for the brush tool:**
- Enable **Snap to grid** for straight, grid-aligned walls (recommended for dungeon maps)
- Disable snap for organic or curved wall layouts
- When snap is off, the tool uses image edge detection to refine wall placement

### Snap-to-Wall for Doors and Windows

When drawing a **door** or **window**, CozyVTT can automatically **snap to an existing wall** and replace a section of it — saving you from manually splitting walls.

**How it works:**

1. Select a door or **Window** from the **Draw type** buttons
2. Click near an existing wall to start — the starting point snaps to the nearest wall (shown as a green dot)
3. Click a second point along the **same wall** — the endpoint also snaps
4. CozyVTT automatically:
   - Removes the original wall segment between your two points
   - Creates the door or window segment in its place
   - Preserves the remaining wall stubs on either side

**Visual feedback:**
- Green snap dots appear when your cursor is near a wall
- The preview line changes color: **violet** for doors, **blue** for windows
- Both dots turn green when snapping to the same wall (confirming the replacement will work)

This reduces the old workflow (split wall twice → delete middle segment → draw door) down to just **two clicks**.

### Editing Walls

- **Select mode** — Click a segment to change its type or delete it
- **Drag endpoints** — In Select mode, click and drag any endpoint dot to reposition it; all connected segments move together
- **Merge points** — In Select mode, click an intermediate point (connecting exactly 2 same-type segments) and click **Merge point** to join them into one straight segment
- **Split** — Click on a wall segment to add a midpoint

### Selecting and Moving Walls

In **Select** mode you can pick up walls and move them, which is the way to fix
a wall set that does not line up with its artwork.

| To do this | Do that |
|---|---|
| Select one wall | Click it |
| Add or remove one | **Shift**+click |
| Select an area | Drag a box over empty space; anything it touches comes with it |
| Select every wall | **Ctrl+A** (**Cmd+A** on a Mac) |
| Move what is selected | Drag any of it, or nudge with the **arrow keys** |
| Move by a whole square | **Shift** + an arrow key |
| Delete what is selected | **Delete** or **Backspace** |
| Let go | **Escape** once clears the selection, again puts the tool away |

These keys, like **Ctrl+Z** and **Ctrl+Y** below, act on the map only while you
are not typing. In the chat box, a note or any other text box they type as
usual and leave the walls alone.

Changing the wall type applies to everything selected, so a boxful of walls can
become windows at once. **Ctrl+Z** undoes a move or a delete like any other wall
edit, and players see the change straight away without reloading.

> **Lining walls up with a map image.** If a map's walls sit beside the artwork
> instead of on it, usually because the file they came from was cropped, select
> them all and nudge them into place with Shift and the arrow keys.

### Drawing Walls Efficiently

1. **Use the brush with snap-to-grid** — The fastest way to trace dungeon walls
2. **Trace room boundaries first** — Outline major rooms, then add hallways and secondary walls
3. **Use doors sparingly** — Every door is an interactive element players can click; use them for actual openable doors, not decorative arches
4. **Use snap-to-wall for doors/windows** — Much faster than splitting walls manually
5. **Drag endpoints to fine-tune** — Adjust wall positions without redrawing
6. **Select and move** — Pick up a wall, a room's worth, or the lot, and move them together (see above)

> **Tip:** Maps created in tools like Dungeondraft or Dungeon Alchemist can be exported as Universal VTT (.uvtt) files, which include wall data directly — no manual wall drawing needed. Use **Import UVTT** instead.

### Importing a Universal VTT file

**Import UVTT** at the top of the Map Library takes a `.uvtt`, `.dd2vtt` or
`.df2vtt` file and makes a map from it: the picture, the walls, the doors and
any lights, all placed for you. If the file brings lights, the map starts with
dynamic lighting on; otherwise it starts off, like any new map.

**The picture goes into the campaign's library.** Import UVTT files the
map's picture as a **Campaign** asset, so everyone in the campaign can browse it
in the Asset Library as soon as the import finishes, even though the map itself
stays yours until you switch to it. There is no option to import it as
Personal. To keep a surprise map's picture hidden, open it in the Asset Library
straight after importing (it has the map's name), and under **Move to…** choose
**Personal**, then **Move to Personal**. The map keeps its picture, and your
players can see it once you switch to that map. Until you move it, anyone
browsing the library can see it.

**Size limits.** The picture inside the file must be a PNG, JPEG or WebP no larger than the map size limit (50 MB unless your host changed it), and at most 16,384 pixels on each side. An animated WebP also has the frame limits an uploaded map has (see [Asset Types](USER_GUIDE.md#asset-types) in the User Guide). A file whose picture is over a limit is refused with a message saying which, and nothing is imported. It travels inside the file as text, which makes the file about a third bigger than the picture, so the import accepts a file of up to the map limit plus a third plus 8 MB (75 MB at 50 MB). A file over that is refused straight away with a message saying so. A map holds at most 5,000 wall segments, doors included, and 200 lights; a file with more is refused before anything is imported, and if it would fit without its furniture walls the message says so. A file holding more than a million points, doors, lights and settings in all, far more than any map uses even with its furniture walls left in the file, is refused straight away. The map's name can be up to 200 characters. A PDF is not accepted as a map picture, here or anywhere else, since a PDF cannot be drawn on the map. If the file is refused although it is under these limits, the proxy in front of CozyVTT may have a smaller limit (your host can raise it; see *Upload Size Limits* in the Deployment guide).

**One import at a time.** Start the next import once the last one has finished. A second file sent while one is still being read is refused with "Another import is still running", and nothing is lost: send it again. Importing a folder of maps one after another is never slowed down. If another DM on the same server is importing a map at the same moment, yours waits until theirs has been read and then goes ahead; with very large files that can add a few seconds. While yours uploads, waits and runs, the **Import UVTT** button shows a spinning circle. Two limits keep one import from holding up everyone else's, and either way the answer comes within a minute of your file finishing its upload, in red at the top of the Map Library:

| What happens | What the Map Library shows | What to do |
|---|---|---|
| Your import would have to wait more than 20 seconds for other DMs' imports | "Another map import is running on the server. Try again in a minute." | Import the file again a minute later. Nothing was saved. |
| Your import takes longer than 30 seconds once it has started | "This map import took longer than 30 seconds and was stopped, so nothing was saved. Try again in a minute." | Import the file again a minute later. If it happens every time, the server may be too busy or too slow for a picture that large: export it smaller from your mapping tool. |

If you close the page or lose your connection while your import is waiting its turn, it is dropped and nothing is imported.

**One file is one map.** A Universal VTT holds a single picture, so a dungeon
with several levels comes as one file per level, and each one becomes its own
map in CozyVTT. That is how the format works everywhere, not a CozyVTT limit.

**Furniture walls.** Some tools keep the walls for furniture, pillars and
crates apart from the room walls. They block sight the same way a wall does, so
whether a table should hide what is behind it is your call: when a file has
them, the import asks, and leaving the box unticked means only the architecture
blocks sight.

**If CozyVTT asks "Some walls sit outside this map's picture".** The file
describes walls in places its own picture does not reach. That normally means
the tool that exported it cropped the picture to part of the map but wrote out
the walls for all of it, which is a fault in that tool rather than in the file
you chose or in CozyVTT. Import it and everything inside the picture works
normally; the walls beyond the edge arrive with nothing underneath them, and
they cannot block sight, because sight stops at the edge of the map. If a whole
section of your map is missing its artwork, check whether the tool you exported
from can export that section on its own, or export the map as a PNG instead and
[add it as an ordinary map](#adding-maps-to-your-campaign).

### Exporting a Universal VTT file

Open the **Map Library** and click the **download** button (**Export as .uvtt file**) on the map's card, between the pencil and the bin. Your browser saves the map as a `.uvtt` file named after it once the whole file has arrived, which for a large map picture can take a few seconds. A script or a tool built on the unsupported HTTP surface can fetch the same file (`GET /api/campaigns/{campaignId}/maps/{id}/export-uvtt`, DM only). Importing that file back gives a map that sees and lights the same way, with the limits of the format: a window is written as an open doorway, because the format has no windows and a wall in its place would block sight, so it comes back as an open door; a locked door comes back as an ordinary closed door; and a switched-off light is kept and comes back switched off, though other tools may show it lit. Tokens, fog and the spirit layer are not included.

A map whose picture is not a PNG, JPEG, WebP or GIF image, such as a map picture an older version of CozyVTT stored as a PDF, cannot be exported: the Map Library says so, and nothing is saved. Choose a map picture for it in **Edit Map**, then export it again.

### Undo / Redo

Wall edits support full undo/redo:
- **Ctrl+Z** (or Cmd+Z) — Undo last wall change
- **Ctrl+Y** / **Ctrl+Shift+Z** — Redo
- The undo/redo buttons are also in the Walls panel

Undo/redo applies to: placing walls, deleting walls, splitting, merging, moving walls and dragging endpoints. Opening or closing a door is not a wall edit and is not undone; click the door again. Nor is anything someone else changes: when a player opens a door, your map shows it at once, and undoing your own last edit leaves it open.

The history belongs to the map it was made on. Switching to another map starts with nothing to undo, so an undo can never put one map's walls onto another.

### Enabling Dynamic Lighting

Dynamic lighting is off on a new map, unless the map was imported from a Universal VTT file that brought lights. To enable it:

1. Open the **Map Library** and click the **pencil** (Edit map) on your map
2. In **Edit Map**, tick **Enable Dynamic Lighting**
3. Click **Save Changes**

Once enabled, players only see the areas their characters have line of sight to, and within that, only what is lit or within their darkvision. The rest of the map is black.

The same goes for a token while you carry it. A player sees it move only while it is somewhere they can see: carry it out of their sight and it leaves their map at that point, carry it into their sight and it appears there.

Sight is worked out from the middle of each token. A Large or Huge token sees from the centre of the squares it covers, and another token counts as seen when the middle of its squares can be seen: a large creature whose middle is behind a wall stays off a player's map even if its edge reaches past the wall.

*Screenshot pending — Map settings with Dynamic Lighting checkbox.*

### Global Illumination

**Global Illumination** is a per-map switch, in **Edit Map** and at the top of the **Lights** panel. With it on, everything in a token's line of sight counts as lit, so walls are all that limit what a player sees; lights only add glow. With it off, lights and darkvision decide: a player sees what their tokens' darkvision reaches, plus whatever a light source lights, and the square they stand on.

New maps start with it off. Maps made before it existed have it on, which is exactly how lighting always worked for them, so nothing changes at your table until you untick it. When you do, the Lights panel warns you if there are no lights on the map yet: until you place one, or give the party darkvision, players see almost nothing.

### Explored Areas

On a map with dynamic lighting, the places a player's tokens have seen stay on that player's map, greyed and darkened, until they can see them again. Each player has their own memory of a map, kept on the server, so it survives a reload and a change of device, and it is never used to decide what the server sends them: it only greys in map artwork they already had. The DM view never shows it; use **Preview Player View** to see a player's, either by picking the player or by picking a token they control. The preview keeps up with that memory as it grows, and it adds to it: move a player's token while previewing them and the ground it sees is remembered for that player, whether or not they are connected. Only where a token is put down counts: picking a player's token up and carrying it about shows the player the token moving, but reveals nothing to them and adds nothing to their memory until you put it down, and nothing at all if you put it back.

- **Remember Explored Areas** in **Edit Map** switches it per map. New maps start with it off; maps from before it existed have it on.
- **Reset explored areas** at the bottom of the **Fog of War** panel forgets what every player has seen of the map (it asks for a second click). Their view right now is unchanged; only the grey memory goes.

### Darkvision

Each token has a **Darkvision** value, in grid squares: how far it makes things out with no light at all. **0 means none**, which is what a new token starts with; 12 squares is 60 ft at the usual 5 ft a square, the common darkvision, and the field's hint works the feet out for the map's own scale. It never limits how far a lit thing can be noticed.

Set it in the **Token Manager** when placing a token, or afterwards from **Edit Token** (right-click the token, or the pencil in the Token Roster), which opens for player tokens too. Only you can change it: it decides what the server sends that token's player.

> **Tip:** With no darkvision and no lights nearby, a player sees only the square their token stands on. If that is not what you want for a map, tick **Global Illumination** in the map's settings (see above).

### Light Sources

Place light sources on the map to illuminate areas for players. Each light has two radii that match standard TTRPG light rules:

- **Bright radius** — the inner zone of full, clear visibility. Characters can see normally within this area.
- **Dim radius** — the outer zone of reduced visibility. In D&D 5e this corresponds to "lightly obscured" (disadvantage on Perception); in PF2e it grants the "concealed" condition.

When two dim zones from different light sources overlap, the combined area is treated as bright light.

#### A light does not see for your players

A light shows a player something only where their own character could already
have seen it. Walls block sight as well as light, so a lamp burning inside a
closed room reveals nothing to someone standing outside it, and the creatures in
that room are not sent to their browser at all until they can see in. This is how
dynamic lighting works in every virtual tabletop that has it, and it is what lets
you light a building in advance without spoiling what is inside.

A token's **Darkvision** governs how far it makes things out in the dark. It
does not limit how far it can notice something that is lit: a character with
little or no darkvision still sees a bonfire across a field, provided nothing
solid is in the way.

Two practical consequences when you are building a map:

- **A room stays dark until someone can see into it.** If you want a lit room
  visible from the corridor, leave a door or a gap — a sealed room reads as
  darkness, which is usually what you want.
- **Windows are not walls.** A window segment passes light and sight, so a lit
  room behind one *is* visible from outside. That is the tool for "you can see
  the lamp burning through the shutters".

> Maps made before 1.5.0 have **Global Illumination** on, so a lit room is
> visible to everyone with line of sight into it, as it always was. Untick it
> in **Edit Map** to make lights and darkvision decide what a player sees.

#### Placing Lights

1. Open the **Lights** panel among the DM tool panels at the top right of the map
2. Click **Place**, then click on the map to drop a light
3. Choose a **preset** (Candle, Torch, Lamp, Lantern, Campfire) or dial in custom bright and dim radii
4. Pick a color from the palette, or type a hex colour such as `#ff9933` (the `#` is optional); it applies once all six digits are in

Players see the result straight away: a creature a new light shows appears on their screens, and one left in the dark when a light is moved, switched off or removed disappears. Opening or closing a door works the same way. With dynamic lighting on, a player can open or close only a door one of their characters can see, and with fog of war on only a door beside a square you have revealed to them; spectators cannot open or close doors at all.

| Preset | Bright (sq) | Dim (sq) | Typical Use |
|--------|-------------|----------|-------------|
| Candle | 1 | 2 | Desk, altar |
| Torch | 4 | 8 | Wall sconce, carried torch |
| Lamp | 3 | 6 | Oil lamp on a table |
| Lantern | 6 | 12 | Hooded lantern |
| Campfire | 8 | 16 | Outdoor fire pit |

#### Editing & Moving Lights

Switch to **Select** mode to click on a light. You can then drag it to reposition, adjust its radii and color, untick **Enabled** to put it out (an extinguished torch), or click **Delete Light**. Press **Esc** to put the light tool away.

> **Tip:** The DM always sees light icons on the map. Toggle **Preview Player View** to see how the bright/dim zones actually look to players; the icons are hidden there, as they are for players.

### Previewing the Player View

As DM you always see all walls, all tokens and the full map. To see what a player is actually seeing:

- Click **Preview Player View** in the map's toolbar, or under it in the tactical view (it appears when dynamic lighting or fog of war is on, and stays while you preview), then pick whose eyes to look through in the box beside it: a **player**, a single **token**, or **All player tokens**
- Your canvas switches to that view: the chosen tokens' darkvision, the lights they can see, the doors they can actually see (in their line of sight and lit, within their darkvision, or under Global Illumination), the fog exactly as it is revealed, and the ground that player remembers, kept up to date as their token moves. Tokens that view would not have been sent are not drawn
- Your tool panels stay, so you can place lights and walls while watching the result. The light markers are hidden, as they are for players, so to select or move a light, return to your own view first
- The preview is on the plane that viewer is on: a player whose token you have sent to the spirit layer is previewed in the spirit realm, with the spirit layer image, the spirit tint and only spirit-plane tokens, seeing through their spirit token, exactly as their own screen shows it. So is a single token on the spirit layer (the picker marks those *(spirit)*), and every view while the spirit layer is open to everyone. **All player tokens** stays on the material plane unless the spirit layer is open to everyone
- The preview shows exactly what that viewer is sent, the hover card and a token being moved included: a creature's hit points only once its HP bar is on, and an obscured token as the grey shape. **All player tokens** masks every obscured token, since nobody at a shared screen is its sole controller

**Running the game in person, on one projected screen?** You move every token yourself, so there are no player accounts to preview as. Pick a token to show the table what that character can see, or **All player tokens** for the whole party's view with the monsters' sight left out. Previewing one token also shows what the player who controls it remembers, so you see that character's explored ground as well as what they can see now, and moving the token while you preview it adds to that memory, so a game you run alone still builds up each player's explored ground. **All player tokens** shows none, because it is several people at once and their memories laid over each other would describe nobody.

Click the button again to return to your own view.

### Performance Notes

- **Under 200 wall segments** — The visibility algorithm scans all walls directly. Plenty fast for typical dungeon layouts.
- **Over 200 wall segments** — A spatial grid index activates automatically to prune distant walls from the raycasting calculation. Maps with 500+ segments run at full frame rate.

---

## The Spirit Layer

The Spirit Layer is a second plane for your map — useful for games where some characters can perceive things others can't (astral space in Shadowrun, the ethereal plane in D&D, the spirit world in various systems).

It is a **separate plane, not a see-through overlay.** Someone viewing the spirit realm sees the tokens on that plane *instead of* the ordinary ones, not as well as them. You, as DM, always see both.

### Sending players to the spirit realm

There are two ways a player ends up there:

- **The whole table at once.** Click **Spirit Layer** (the ghost icon) in the campaign header and open the veil with the switch at the top of the panel. Every player is in the spirit realm until you close it again.
- **One player at a time.** Give a player control of a token that lives on the spirit layer. Any player controlling a *visible* spirit-layer token on the current map sees the spirit realm; everyone else stays on the material plane. **Hiding that token takes the player back to the material plane:** a hidden token does not count, so hide it only when you mean them to leave. A spectator is never moved by a token, only by the whole-table switch above.

*Screenshot pending — Spirit Layer control panel.*

Players in the spirit realm see a pulsing **Spirit Realm** badge in the corner of the map, so they know why the view changed.

> **A player in the spirit realm cannot see ordinary tokens — including their own.** That is the point: they have left the material plane. It has one surprising consequence, below.

### The Spirit Layer and dynamic lighting

On a map with **dynamic lighting** switched on, a player sees by their own token's line of sight. A player who is in the spirit realm but has no spirit-layer token has nothing to see with — so the map renders **completely black** for them.

If a player reports a black map, check whether the veil is open in the **Spirit Layer** panel. Either close it, or give that player a spirit-layer token to look through.

### Spirit Layer Styles

The **Spirit Layer** panel offers five looks for the spirit realm:

- **Wispy** — drifting mist, the default
- **Ethereal** — a shimmering silver-teal glow
- **Shadow** — dark and ominous
- **Dream** — shifting violet, for a fey or psychic realm
- **Custom** — your own colour (great for matching your game's lore, e.g., a sickly green necrotic haze), with one of four animations: **Particles**, **Shimmer**, **Shadow** or **Rainbow**

*Screenshot pending — Map with wispy spirit layer overlay.*

*Screenshot pending — Map with custom color spirit layer overlay.*

### Token Visibility in the Spirit Layer

Every token sits on exactly one plane: the material one, or the spirit layer. Moving a token to the spirit layer is what makes it visible to players in the spirit realm — and hides it from everyone still on the material plane. This is how you show astral or spiritual entities only to the characters with the perception to see them.

Choose the plane when you place a player or creature token (**Place on Layer** in the Token Manager; objects always go on the material plane), or move one afterwards with **Send to Spirit Realm** and **Return to Material Plane** in the Token Manager's list or on the token's right-click menu.

To clear spirit-layer tokens off your own screen, use the ghost button at the right end of the map toolbar (top left of the map). It hides them from your view and shows them again, and changes nothing for players.

*GIF pending — Sending a token to the spirit realm.*

---

## Atmosphere Controls

Set the mood with audio and visual effects — the Atmosphere panel is your toolkit for immersion.

### Opening the Atmosphere Panel

Click **Atmosphere** (the cloud icon) in the campaign header.

*Screenshot pending — Atmosphere panel.*

### Ambient Audio

Upload audio files to your Asset Library (type: **Audio**; MP3, Ogg or WAV, an Ogg file recorded in Opus included), then select them in the Atmosphere panel. All connected players hear the audio automatically.

- Set a specific audio track for the current scene
- Once a track plays, the panel shows **Now Playing** with a stop button, a volume slider with a mute button, and a **Loop track** switch. The switch starts on, so a track repeats until you change or stop it; turn it off for a sound that should play once. Volume, mute and looping change for the whole table, not only your screen
- Use ambient sounds (rain, tavern chatter, dungeon drips) to set the scene without narrating it

**Which tracks you can play.** The panel lists your own audio, anything in the global library, and audio uploaded to this campaign. Audio belonging to a *different* campaign is not offered, even one you play in, because it belongs to that table.

**Vibes carry their own music.** A track picked in the period editor starts whenever you switch to that period. The Atmosphere panel then acts as a live override: stop its track, or let a non-looping one finish, and the vibe's music comes back on its own. Stopping the vibe's own track from the panel silences the table until the next vibe switch. The return after a finished one-shot is sent by your browser, so keep your tab open while one plays.

**What your players can hear.** The sound is not relayed from your computer; each player's browser fetches the track from your CozyVTT instance. So while a track is playing, everyone in the campaign can fetch that one track, including a track from your personal library. Stop it, and it is private to you again. Nothing else in your library is exposed, and no one can browse or list your audio.

*GIF pending — Setting ambient audio and the player hearing it start.*

### Atmosphere Effects

Visual particle overlays render on top of the map to complement your audio. Choose one under **Particle Overlay** in the panel; click the active one again, or **None**, to clear it. Six effects are available:

| Effect | Description |
|--------|-------------|
| Rain | Falling rain drops with diagonal wind drift |
| Mist | Slowly drifting fog banks |
| Leaves | Autumn leaves swept across the screen |
| Sparkles | Twinkling magic particles |
| Snow | Gentle snowfall with horizontal sway |
| Wind | Horizontal wind streaks and gust clouds |

*Screenshot pending — Map with atmosphere effect applied.*

**Pro tip:** Layer effects purposefully. Spooky dungeon? Set the vibe to night and add mist. Forest ambush? Leaves with suspenseful audio. Magical temple? Sparkles with ethereal music.

---

## Session State and Continuity

CozyVTT remembers your campaign between sessions, so you can pick up exactly where you left off.

### What Gets Saved

Everything is stored as you play, so there is no save step and nothing is lost by closing the page:

- **Token positions**, fog, walls and lights — everyone stays put on the map
- **Chat and dice history** — the full log is there when players rejoin
- **Map selection** — the active map remains active
- **Atmosphere settings** — audio, effects and the vibe are remembered
- **Explored areas** — each player's memory of a lit map

A **fight in progress** goes on where it was, too: after a restart or an upgrade the initiative order, the round, whose turn it is and what it has spent are back, and so are concentration, conditions with their repeated saves, Bless and the other spells in the tracker, the areas and walls spells left on the map, readied attacks, and the Legendary Action and once-a-turn uses already taken. Nobody has to do anything; pages reconnect by themselves.

- **A question that was waiting for an answer** (Uncanny Dodge, Stunning Strike, a reaction spell) is settled so that no turn hangs, and the chat says so. When the server is stopped or upgraded normally, the question counts as declined: the roll goes on without it, and nothing is spent for it. When the server was cut off (a crash, a power cut), it depends on how far the action had come: before its damage or effect was in, the action has not happened and is not spent, so take it again; after, it stands as it was, without the feature. In the rare case it was stopped half-way (Relentless Rage), the chat asks you to check. You alone also get a message naming the creature and the question. What an earlier answer to the same roll had already spent (a Counterspell's slot, an inspiration die) stays spent.
- **Undo does not reach past a restart.** What was done before it is changed back by hand.
- **A sudden cut can lose the last moment.** The fight is saved a few hundredths of a second after each change, apart from the hit points on sheets and tokens. After a crash, glance at the turn bar: a turn or a spent action from that very instant may need setting again.
- If a saved fight cannot be read (after going back to an older version, say), it is dropped and you are told; hit points, conditions and spell slots are as they were, and you start the fight again.

### Resuming a Session

When you're ready to play again, navigate to the campaign and click **Start Session**. Players will see token positions and map exactly as you left them.

*Screenshot pending — Campaign page loading with preserved state.*

### Multi-Session Campaign Tips

- **Use your Notes tab** to leave yourself reminders about where the party is and what's happening; nobody else can read it. The session notes you write when you end a session are the recap for the table.
- **Update token HP** at session end so it reflects the party's state going into the next session
- **Tidy up old join/leave notices** if your campaign is old enough to have them — the eraser at the top of the chat panel removes those and nothing else (see [The Campaign Roster](#the-campaign-roster)). There's no way to clear the conversation itself, and no need to: old chat doesn't affect gameplay, and you can scroll back through it whenever you want

---

## Tips and Best Practices

### Before the Session

1. **Upload your maps early** — Don't spend the first ten minutes of a session uploading files
2. **Pre-place tokens** — Set up the starting map and place tokens in their starting positions
3. **Queue up your audio** — Test that your ambient tracks sound right before players join
4. **Double-check the roster** — Make sure all players have their characters assigned and tokens placed
5. **Start the session a few minutes early** — Let players connect and get settled before the story begins

### During the Session

- **Use the vibe tracker** to signal tone shifts without breaking narrative immersion
- **Roll in the open** for skill checks players would witness; roll secretly for perception checks and DM rolls
- **Switch maps with confidence** — the transition is instant; use it for dramatic scene changes
- **Keep the initiative tracker visible** during combat so players always know whose turn it is
- **Update HP as it changes** — real-time HP updates make combat feel alive

### Running Multiple Campaigns

As a DM, you can run as many campaigns as you like simultaneously. Each campaign is completely isolated — separate maps, tokens, rosters, chat logs, and state. Switch between them freely from the dashboard.

### Working with the Admin

If you're on a shared CozyVTT instance, coordinate with your platform administrator for:
- Creating accounts for new players before you invite them
- Uploading assets to the Global scope (available to all DMs on the platform)
- Recovering from any platform-level issues

---

*For player-perspective features, see the [Player Guide](PLAYER_GUIDE.md).*

*For general platform features, see the [User Guide](USER_GUIDE.md).*
