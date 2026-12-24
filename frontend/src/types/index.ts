import type { CharacterHpInfo } from '@/utils/characterHp';
import type { CharacterRules } from '@/utils/characterRules';
import type { Facing, Figure } from '@/figures/types';
import type { CombatPlay } from './combatPlay';
// ============================================
// CozyVTT Frontend Type Definitions
// Mirrors backend API models (Prisma schema)
// ============================================

// ============================================
// Enums
// ============================================

import { GameSystem } from './gameSystem';

export { GameSystem };

export enum PlatformRole {
  ADMIN = 'ADMIN',
  USER = 'USER',
}

export enum CampaignRole {
  DM = 'DM',
  PLAYER = 'PLAYER',
  SPECTATOR = 'SPECTATOR',
}

export enum CampaignStatus {
  PREPARATION = 'PREPARATION',
  ACTIVE = 'ACTIVE',
  PAUSED = 'PAUSED',
  INACTIVE = 'INACTIVE',
  COMPLETED = 'COMPLETED',
  ARCHIVED = 'ARCHIVED',
}

export enum InvitationStatus {
  PENDING = 'PENDING',
  ACCEPTED = 'ACCEPTED',
  DECLINED = 'DECLINED',
}

export enum AssetType {
  MAP = 'MAP',
  TOKEN = 'TOKEN',
  AUDIO = 'AUDIO',
  AVATAR = 'AVATAR',
  DOCUMENT = 'DOCUMENT',
  OTHER = 'OTHER',
}

export enum AssetScope {
  GLOBAL = 'GLOBAL',
  USER = 'USER',
  CAMPAIGN = 'CAMPAIGN',
}

export enum MessageType {
  PLAYER = 'PLAYER',
  DM = 'DM',
  SYSTEM = 'SYSTEM',
  DICE_ROLL = 'DICE_ROLL',
  CHARACTER_ACTION = 'CHARACTER_ACTION',
}

export enum TokenLayer {
  TOKEN = 'token',
  SPIRIT = 'spirit',
}

export enum TokenType {
  PLAYER = 'player',
  NPC    = 'npc',
  OBJECT = 'object',
}

export enum TokenDisposition {
  FRIENDLY = 'friendly',
  NEUTRAL  = 'neutral',
  HOSTILE  = 'hostile',
}

export type TokenDisplayMode = 'pog' | 'top-down' | 'full-art';

/** NPC stat block — game-system-agnostic container for combat stats. */
/**
 * How proficient a creature is in a save or skill.
 * 'custom' marks a bonus set explicitly rather than derived — used for homebrew
 * and for published creatures whose printed value does not decompose into
 * ability modifier plus a whole number of proficiency bonuses.
 */
export type ProficiencyLevel = 'none' | 'proficient' | 'expertise' | 'custom';

/** Proficiency metadata backing a creature's derived save and skill bonuses. */
export interface NpcProficiencies {
  /**
   * Overrides the proficiency bonus derived from challenge rating, for the rare
   * published monster whose printed values do not match the CR table.
   */
  bonusOverride?: number;
  saves?: Record<string, ProficiencyLevel>;
  skills?: Record<string, ProficiencyLevel>;
}

export interface NpcStatBlock {
  /** Armor Class / Defense rating */
  ac: number;
  /**
   * Maximum hit points. Optional: stat blocks saved before HP was tracked have
   * none, and callers fall back to a default (see CreatureLibrary placement).
   */
  hpMax?: number;
  /** Hit dice expression, e.g. "7d8+14" (informational) */
  hitDice?: string;
  /** Speed (e.g. "30 ft." or "30 ft., fly 60 ft.") */
  speed: string;
  /** Ability scores */
  abilities: {
    str: number;
    dex: number;
    con: number;
    int: number;
    wis: number;
    cha: number;
  };
  /**
   * Saving throw bonuses as totals, e.g. { "dex": 5, "wis": 3 }.
   * These stay the value that is displayed and rolled. Where `proficiencies`
   * has a matching entry the total is derived and rewritten on save; where it
   * does not, the stored value is preserved verbatim (which is how every stat
   * block created before proficiency tracking keeps working unchanged).
   */
  savingThrows?: Record<string, number>;
  /** Skill bonuses as totals, e.g. { "perception": 5, "stealth": 7 }. See savingThrows. */
  skills?: Record<string, number>;
  /**
   * How each bonus above is arrived at. Optional throughout — absent means
   * "legacy data, take the totals as given".
   */
  proficiencies?: NpcProficiencies;
  /** Damage vulnerabilities */
  damageVulnerabilities?: string;
  /** Damage resistances */
  damageResistances?: string;
  /** Damage immunities */
  damageImmunities?: string;
  /** Condition immunities */
  conditionImmunities?: string;
  /** Senses, e.g. "darkvision 60 ft., passive Perception 15" */
  senses?: string;
  /** Languages */
  languages?: string;
  /**
   * Attribute modifiers, used by systems that print modifiers rather than
   * scores. Pathfinder 2e stat blocks give "Str +4" directly and have no
   * underlying score, so deriving one from `abilities` would be an invention.
   * Absent for D&D 5e, where `abilities` holds scores and the modifier is
   * derived.
   */
  attributeModifiers?: {
    str: number;
    dex: number;
    con: number;
    int: number;
    wis: number;
    cha: number;
  };
  /** Challenge rating, e.g. "1/4", "5" */
  challengeRating?: string;
  /**
   * Creature level, for systems that rate creatures by level rather than
   * challenge rating (Pathfinder 2e). Kept separate from challengeRating so
   * neither system has to pretend to use the other's scale.
   */
  level?: number;
  /** XP value */
  xp?: number;
  /** Special traits/abilities (name + description pairs) */
  traits?: Array<{ name: string; description: string }>;
  /** Actions (name + description pairs) */
  actions?: Array<{ name: string; description: string }>;
  /** Bonus actions */
  bonusActions?: Array<{ name: string; description: string }>;
  /** Reactions */
  reactions?: Array<{ name: string; description: string }>;
  /** Legendary actions */
  legendaryActions?: Array<{ name: string; description: string }>;
  /** Creature type, e.g. "Medium humanoid (goblinoid)" */
  creatureType?: string;
  /** Alignment, e.g. "neutral evil" */
  alignment?: string;
  /** Game system this stat block is designed for */
  gameSystem?: string;
  /** Any extra freeform notes */
  notes?: string;
}

/** Creature template from the library (DB model). */
export interface CreatureTemplate {
  id: string;
  name: string;
  gameSystem: GameSystem | null;
  source: string;
  challengeRating: string | null;
  creatureType: string | null;
  alignment: string | null;
  imageUrl: string | null;
  statBlock: NpcStatBlock;
  size: { width: number; height: number };
  disposition: TokenDisposition;
  displayMode: TokenDisplayMode;
  /** How it stands in the tactical view; none is a round marker. */
  figure?: Figure | null;
  createdById: string | null;
  campaignId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TokenHp {
  current: number;
  max:     number;
  temp:    number;
}

/** Reusable token template — saved configuration for placing tokens across maps. */
export interface TokenTemplate {
  id: string;
  name: string;
  imageUrl: string | null;
  type: TokenType;
  disposition: TokenDisposition | null;
  displayMode: TokenDisplayMode;
  /** How it stands in the tactical view; none is a round marker. */
  figure?: Figure | null;
  size: { width: number; height: number };
  notes: string | null;
  hp: TokenHp | null;
  showHpBar: boolean;
  statBlock: NpcStatBlock | null;
  sightRadius: number | null;
  campaignId: string;
  createdById: string | null;
  createdAt: string;
  updatedAt: string;
}

// ============================================
// User & Authentication
// ============================================

export interface User {
  id: string;
  email: string;
  displayName: string;
  platformRole: PlatformRole;
  globalAssetManager: boolean;
  /** May edit or delete anyone's character template, not just their own. */
  templateEditor: boolean;
  mfaEnabled: boolean;
  avatarUrl: string | null;
  bio: string | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  mustChangePassword?: boolean;
  isApproved?: boolean;
  preferences?: UserPreferences | null;
  /**
   * For an administrator without two-factor authentication: when it becomes
   * required, after which the server refuses everything but enrolment. Null
   * or absent for everyone else.
   */
  adminMfaDeadline?: string | null;
  /** How many MFA backup codes are left; null with MFA off. */
  mfaBackupCodesRemaining?: number | null;
}

/** A campaign member's user, as the campaign routes send it. */
export type MemberUser = Pick<User, 'id' | 'displayName' | 'avatarUrl'>;

/** A chat message's author, as the message routes send it. */
export type MessageUser = Pick<User, 'id' | 'displayName'>;

/** One of the newest accounts on the Admin Panel's activity tab (GET /api/admin/activity). */
export type AdminRecentUser = Pick<
  User,
  'id' | 'email' | 'displayName' | 'platformRole' | 'mfaEnabled' | 'createdAt' | 'lastLoginAt'
>;

/**
 * A user as the Admin Panel's user list has them (GET /api/users, admins
 * only): when the account's sign-in lock ends, or null when it is not locked.
 * Absent on a user from any other route.
 */
export interface AdminListedUser extends User {
  signInLockedUntil?: string | null;
}

/** One match from the invite picker's search: never an email address. */
export type InvitableUser = Pick<User, 'id' | 'displayName' | 'avatarUrl'>;

/** GET /api/campaigns/:campaignId/invitable-users: at most 20 matches, and whether there were more. */
export interface InvitableUserSearch {
  users: InvitableUser[];
  hasMore: boolean;
}

/**
 * A shareable starter sheet. Visible to everyone; editable by its author, an
 * admin, or a user with `templateEditor`.
 *
 * Distinct from the hardcoded starter presets served by
 * `/api/characters/templates/:system/:name`, which are compiled into the
 * backend rather than stored as rows.
 */
export interface CharacterTemplate {
  id: string;
  name: string;
  description: string | null;
  gameSystem: GameSystem | null;
  /** Always a GLOBAL asset — a template is readable by everyone, so its image must be too. */
  tokenImageUrl: string | null;
  data: unknown;
  createdById: string | null;
  createdBy: { id: string; displayName: string } | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * A template as the list sends it: everything but the sheet, which
 * GET /api/character-templates/:id serves.
 */
export type CharacterTemplateSummary = Omit<CharacterTemplate, 'data'>;

// ============================================
// Admin Types
// ============================================

export interface AssetTypeStat {
  type: string;
  count: number;
  sizeBytes: number;
}

/** GET /api/admin/health: whether each part of the server is working. */
export interface AdminHealth {
  status: 'healthy' | 'degraded';
  services: { api: 'ok'; database: 'ok' | 'error'; websocket: 'ok' | 'error' };
  /** Live connections open now. */
  connections: number;
}

/** How full the disk holding the uploads folder is (GET /api/admin/stats). */
export interface UploadsDisk {
  totalBytes: number;
  /** What the server can still write. */
  freeBytes: number;
  /** Whole percent used, as `df` counts it. */
  usedPercent: number;
  /** More than 80% full. */
  warning: boolean;
}

export interface SystemStats {
  userCount: number;
  campaignCount: number;
  activeCampaignCount: number;
  totalStorageBytes: number;
  activeSessionCount: number;
  sessionCount: number;
  characterCount: number;
  mapCount: number;
  assetBreakdown: AssetTypeStat[];
  /** Null when the server could not read the disk. */
  uploadsDisk?: UploadsDisk | null;
}

export interface AdminSystemSettings {
  id: string;
  instanceName: string;
  timezone: string;
  allowRegistration: boolean;
  requireAdminApproval: boolean;
  themeId: string;
  customThemeColors: Record<string, string> | null;
  fontId: string;
  customLogoUrl: string | null;
  customFaviconUrl: string | null;
  customMascotUrl: string | null;
}

export interface AppearanceSettings {
  /** The instance's name, which the browser tab shows. */
  instanceName: string;
  themeId: string;
  customThemeColors: Record<string, string> | null;
  fontId: string;
  customLogoUrl: string | null;
  customFaviconUrl: string | null;
  customMascotUrl: string | null;
}

export interface AdminActivitySession {
  id: string;
  sessionNumber: number;
  startedAt: string;
  endedAt: string | null;
  campaign: { id: string; name: string };
}

export interface AdminOnlineUser {
  id: string;
  email: string;
  displayName: string;
  platformRole: PlatformRole;
  lastLoginAt: string | null;
  sessionExpiry: string | null;
}

export interface AdminSystemLog {
  id: string;
  level: string;
  message: string;
  /** The administrator who acted; null for the instance's own lines. */
  userId: string | null;
  /** That administrator's account as it is now; null when there is none, or it has been deleted. */
  actor: { id: string; email: string; displayName: string } | null;
  context: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminActivityData {
  recentUsers: AdminRecentUser[];
  recentSessions: AdminActivitySession[];
  onlineUsers: AdminOnlineUser[];
  recentLogs: AdminSystemLog[];
}

// ============================================
// Public Server Config
// ============================================

/** Upload limits in bytes, keyed by asset type — served by GET /api/config. */
/**
 * The limits a self-hoster can set, one per MAX_<TYPE>_SIZE_MB variable. The
 * same shape comes back from GET /api/config and GET /api/admin/config, so it
 * is declared once here. OTHER is not uploadable and is never reported.
 */
export interface ServerUploadLimits {
  MAP: number;
  TOKEN: number;
  AUDIO: number;
  AVATAR: number;
  DOCUMENT: number;
}

export interface ServerConfig {
  uploadLimits: ServerUploadLimits;
  maxUploadBytes: number;
  /**
   * Whether this instance can send email at all. A bare boolean — the SMTP
   * host, port and credentials stay on the admin-only config endpoint. Used to
   * disable the "also email them" option on a campaign invitation rather than
   * offering something that would silently do nothing.
   */
  smtp?: { configured: boolean };
  /** Optional trusted origin for an explicit read-only snapshot handoff; no credentials. */
  characterMaker?: { origin: string };
}

// ============================================
// Admin Types (extended)
// ============================================

export interface AdminServerConfig {
  uploadLimits: ServerUploadLimits;
  sessionTimeoutMs: number;
  rememberMeTimeoutMs: number;
  smtp: {
    configured: boolean;
    host: string | null;
    port: number;
    user: string | null;
    secure: boolean;
  };
}

export interface AdminBackup {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

/** A file in the uploads folder that no asset names (GET /api/admin/orphaned-files). */
export interface OrphanedFile {
  /** Relative to the uploads folder. */
  path: string;
  size: number;
  modifiedAt: string;
}

export interface OrphanedFilesReport {
  /** At most 5,000, sorted by path; `total` counts them all. */
  files: OrphanedFile[];
  total: number;
  totalBytes: number;
  /** Files no asset names that changed too recently to judge, and are not listed. */
  recent: number;
  minimumAgeMinutes: number;
}

export interface OrphanedFilesDeletion {
  deleted: string[];
  /** Named, but not a leftover file by the time of the delete. */
  skipped: string[];
  failed: string[];
}

export interface AuthResponse {
  message: string;
  user: User;
  mustChangePassword?: boolean;
  pendingApproval?: boolean;
}

export interface MFARequiredResponse {
  mfaRequired: true;
  message: string;
}

export interface MFASetupResponse {
  message: string;
  qrCodeUrl: string;
  secret: string;
}

export interface MFAVerifyResponse {
  message: string;
  backupCodes: string[];
}

export interface MFALoginResponse {
  message: string;
  user: User;
  mustChangePassword?: boolean;
  backupCodeUsed?: boolean;
  remainingBackupCodes?: number;
  warning?: string;
}

// ============================================
// Campaign
// ============================================

export interface Campaign {
  id: string;
  name: string;
  description: string | null;
  ownerId: string;
  gameSystem: GameSystem | null;
  status: CampaignStatus;
  currentMapId: string | null;
  vibeSettings: VibeSettings;
  currentVibe: string | null;
  spiritLayerEnabled: boolean;
  spiritLayerStyle: string;
  chatCooldownEnabled: boolean;
  chatCooldownSeconds: number;
  /** How the campaign's characters are built; null means the defaults (utils/characterRules.ts). */
  characterRules: Partial<CharacterRules> | null;
  createdAt: string;
  updatedAt: string;
  lastPlayedAt: string | null;
  memberships?: CampaignMembership[];
  /**
   * The requesting user's role in this campaign.
   *
   * Sent by `GET /campaigns` and `GET /campaigns/:id` (see `userRole: m.role`
   * in backend/src/routes/campaigns.ts), but it was missing from this interface
   * — code that needed it annotated the value as `any` to get at it, which is
   * how the omission survived.
   */
  userRole?: CampaignRole;
  /**
   * NOTE: from `GET /campaigns/:id` these are METADATA ONLY — the
   * `tokens`/`wallSegments`/`fogData`/`lights`/`annotations` map blobs and the
   * character `data` sheet are NOT included. Fetch the active map via
   * `GET /maps/:id` and a full sheet via `GET /characters/:id`. The types stay
   * full because those endpoints return full objects; do not read the omitted
   * fields off these embedded arrays.
   */
  maps?: CampaignMap[];
  characters?: Character[];
  /** Most recent open (non-ended) session, if any — populated by GET /campaigns/:id */
  activeSession?: { id: string; sessionNumber: number; startedAt: string } | null;
}

export interface VibeSettings {
  /** The server treats a missing flag as on, for settings saved before it existed. */
  enabled?: boolean;
  periods: VibePeriod[];
  [key: string]: unknown;
}

export interface VibePeriod {
  name: string;
  hue: string;
  filter: string;
  audio?: string | null;
}

export interface CampaignMembership {
  id: string;
  userId: string;
  campaignId: string;
  role: CampaignRole;
  characterIds: string[];
  joinedAt: string;
  user?: MemberUser;
}

export interface CampaignInvitation {
  id: string;
  campaignId: string;
  userId: string;
  status: InvitationStatus;
  createdAt: string;
  expiresAt: string | null;
  campaign?: {
    id: string;
    name: string;
    description: string | null;
    gameSystem: GameSystem | null;
    status: CampaignStatus;
    owner?: {
      displayName: string;
    };
    /** The member who runs the game, which is not the owner once it is handed over. */
    dm?: {
      displayName: string;
    } | null;
  };
}

/** An invitation as the campaign's DM lists them. */
export interface CampaignInvitationSummary {
  id: string;
  userId: string;
  createdAt: string;
  expiresAt: string | null;
  user: { displayName: string };
}

// ============================================
// Session
// ============================================

export interface Session {
  id: string;
  campaignId: string;
  sessionNumber: number;
  startedAt: string;
  endedAt: string | null;
  savedState: SessionState | null;
  notes: string | null;
}

/**
 * One of the caller's own notes, as the list returns it.
 *
 * No `content`: a note runs to tens of thousands of characters and the list
 * would otherwise move megabytes every time the panel opened. The body arrives
 * from `getNote`, one note at a time.
 */
export interface PersonalNoteSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * A document as it appears in a campaign's shared list.
 *
 * `id` is the asset id, used with the document serving route. A document is
 * private to whoever uploaded it until a DM shares it with a campaign; this is
 * the shape the list of shared documents comes back in.
 */
export interface CampaignDocument {
  id: string;
  name: string;
  description: string | null;
  /** The stored file's name, whose extension the document is served by. */
  filename: string;
  originalName: string;
  /** As declared at upload. Not what the file is served as. */
  mimeType: string;
  fileSize: number;
  createdAt: string;
  /** Null once the uploader's account is deleted. */
  uploadedBy: { id: string; displayName: string } | null;
  linkedAt: string;
  /**
   * Who shared it. For the campaign's own document this is its uploader, so it
   * is null once that account is deleted, as uploadedBy is.
   */
  linkedBy: { id: string; displayName: string } | null;
  /**
   * True when shared into the campaign by link, which the DM can undo. False
   * when it is the campaign's own document, created or uploaded at CAMPAIGN
   * scope, where there is no link to remove.
   */
  shared: boolean;
  /**
   * Whether the server will take an edit of its text from the signed-in
   * user, by the rule for deleting it. Offer Edit on this alone.
   */
  canEdit: boolean;
}

/**
 * A saved dice roll, shown as a button in the dice panel.
 *
 * Private to whoever saved it and scoped to one campaign, so a table's homebrew
 * rolls do not follow you into an unrelated game. The expression is checked when
 * it is saved against the code that rolls it, so a stored macro can always be
 * rolled.
 */
export interface DiceMacro {
  id: string;
  userId: string;
  campaignId: string;
  name: string;
  expression: string;
  createdAt: string;
  updatedAt: string;
}

/** A note with its Markdown source. */
export interface PersonalNote extends PersonalNoteSummary {
  content: string;
}

/**
 * A campaign the caller is no longer in and still has notes or dice macros
 * in (GET /api/campaigns/left). Notes are titles only, newest edit first.
 */
export interface LeftCampaignSummary {
  id: string;
  name: string;
  notes: PersonalNoteSummary[];
  macros: DiceMacro[];
}

/**
 * One campaign the caller has left (GET /api/campaigns/left/:campaignId):
 * note titles, newest edit first, and macros. A note's text comes from
 * GET /api/campaigns/left/:campaignId/notes/:noteId, one note at a time, or
 * from GET /api/campaigns/left/:campaignId/notes, all of them in one answer.
 */
export interface LeftCampaignDetail {
  campaign: { id: string; name: string };
  notes: PersonalNoteSummary[];
  macros: DiceMacro[];
}

/**
 * A past session as the history list returns it.
 *
 * Deliberately without `savedState`: that is a large blob of token positions
 * kept for resuming a session, and the server does not send it here.
 */
export interface SessionSummary {
  id: string;
  sessionNumber: number;
  startedAt: string;
  endedAt: string | null;
  notes: string | null;
}

export interface SessionState {
  sessionId: string;
  savedAt: string;
  mapId: string;
  tokens: Token[];
  spiritLayerVisible: boolean;
  currentVibe: string;
  annotations: Annotation[];
}

// ============================================
// Character
// ============================================

export interface Character {
  id: string;
  userId: string;
  campaignId: string | null;
  gameSystem: GameSystem | null;
  name: string;
  data: CharacterData;
  tokenImageUrl: string | null;
  /** What it stands as in the tactical view; its tokens follow. Null is the round marker. */
  figure?: Figure | null;
  createdAt: string;
  updatedAt: string;
  /**
   * The owner, as GET /api/characters/:id gives it to anyone who may read the
   * character. Absent from every other response, live updates included.
   */
  user?: { id: string; displayName: string; avatarUrl: string | null };
}

/**
 * A character as GET /api/characters lists it: everything but the sheet,
 * which GET /api/characters/:id serves, plus the campaign it is in.
 */
export type CharacterSummary = Omit<Character, 'data'> & {
  campaign?: { id: string; name: string } | null;
};

/**
 * Character data union type - supports all game systems
 * Import specific types from './game-systems' for type-safe access
 */
export type CharacterData =
  | import('./game-systems').DnD5eCharacterData
  | import('./game-systems').PF2eCharacterData
  | import('./game-systems').SR6CharacterData
  | import('./game-systems').CoC7eCharacterData
  // A character with no game system stores a flexible sheet here. The union
  // omitted it, so `Character.data` never admitted a shape it demonstrably
  // holds — invisible while the flexible editor's props were `any`.
  | import('./flexible-character-sheet').FlexibleCharacterData;

// ============================================
// Map & Tokens
// ============================================

export interface CampaignMap {
  id: string;
  campaignId: string;
  name: string;
  imageUrl: string;
  baseLayerUrl: string;
  spiritLayerUrl: string | null;
  width: number;
  height: number;
  gridSize: number;
  feetPerSquare: number;
  diagonalRule: 'flat' | 'alternating';
  tokens: Token[];
  annotations: Annotation[];
  wallSegments?: import('./walls').WallSegment[];
  fogData?: import('./walls').FogState | null;
  /** Tile heights for the tactical view. Null or absent is a flat board. */
  tileHeights?: import('@/components/campaign/map/iso/heightGrid').HeightGrid | null;
  /** Ground and scenery built by the DM. Null or absent on a map with none. */
  scene?: import('@/utils/mapScene').MapScene | null;
  lightingEnabled?: boolean;
  /** Manual fog of war on this map. Absent on older payloads means on. */
  fogEnabled?: boolean;
  /** Everything in line of sight is lit. Absent on older payloads means on. */
  globalIllumination?: boolean;
  /** Explored areas are remembered per player. Absent on older payloads means on. */
  explorationEnabled?: boolean;
  lights?: import('./walls').LightSource[];
  createdAt: string;
  updatedAt: string;
}

export interface Token {
  id: string;
  characterId: string | null;
  name: string;
  imageUrl: string;
  position: Position;
  size: Size;
  layer: TokenLayer;
  visible: boolean;
  controlledBy: string | null;
  rotation: number;
  conditions: string[];
  metadata: Record<string, unknown>;
  // Token type system
  type:        TokenType;
  disposition: TokenDisposition | null;
  hp:          TokenHp | null;
  showHpBar:   boolean;
  /** The DM's notes. Never sent to players (tokenSentTo), so absent for them. */
  notes?:      string | null;
  initiative:  number | null;
  /**
   * Darkvision, in grid squares: how far the token makes things out with no
   * light (0 = none; 12 = 60 ft at 5 ft a square). It never limits how far a lit thing can be
   * noticed. Decides what the server sends, so only the DM may change it.
   */
  sightRadius?: number;
  /** Display mode: pog (circular + border), top-down (circular, no border), full-art (rectangular, alpha). Default: pog */
  displayMode?: TokenDisplayMode;
  /** How it stands in the tactical view; none is a creature's stand-in (figures/standIn.ts) or a round marker. Never sent of an obscured token. */
  figure?: Figure | null;
  /** Which way it faces there: 0 north, 1 east, 2 south, 3 west. Only for looks; a move sets it. */
  facing?: Facing;
  /** NPC stat block — populated when placing from creature library or entered manually. */
  statBlock?: NpcStatBlock | null;
  /** ID of the creature template this token was created from (if any). */
  creatureTemplateId?: string | null;
  /**
   * The DM has hidden what this token is. Players who do not control it are
   * sent it with its identity masked (utils/tokenMask.ts); only the DM may set it.
   */
  obscured?: boolean;
}

export interface Position {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Annotation {
  id: string;
  type: 'circle' | 'line' | 'rectangle' | 'polygon';
  position: Position;
  color: string;
  [key: string]: unknown;
}

/**
 * One member of a campaign roster, from `GET /campaigns/:id/characters`.
 *
 * The characters here are deliberately not `Character`: the endpoint strips the
 * `data` sheet and returns a derived `hp` in its place, so that no campaign
 * member can read another player's sheet off the roster.
 */
export interface RosterMember {
  userId: string;
  userName: string;
  userAvatar: string | null;
  role: CampaignRole;
  joinedAt: string;
  characters: {
    id: string;
    name: string;
    tokenImageUrl: string | null;
    gameSystem: GameSystem | null;
    userId: string;
    hp: CharacterHpInfo | null;
    /** The features its sheet has that are used as it rests: Arcane Recovery, Magical Cunning… */
    restFeatures?: string[];
  }[];
}

// ============================================
// Asset
// ============================================

/**
 * A campaign that stops an account being deleted: its owner is its DM. An
 * admin clears it by handing the DM seat to one of `members`, or deleting it.
 */
export interface DeletionBlocker {
  id: string;
  name: string;
  members: { userId: string; displayName: string; role: string }[];
}

export interface Asset {
  id: string;
  type: AssetType;
  scope: AssetScope;
  /**
   * Null once the uploader's account is deleted, on the files that outlive it:
   * campaign and global uploads, and personal files something still uses. The
   * avatar and the personal files nothing uses are deleted with the account.
   */
  uploadedById: string | null;
  campaignId: string | null;
  filename: string;
  originalName: string;
  mimeType: string;
  fileSize: number;
  name: string;
  description: string | null;
  tags: string[];
  createdAt: string;
  /** Populated by backend include — available in list responses */
  uploadedBy?: { id: string; displayName: string } | null;
  campaign?: { id: string; name: string } | null;
  /**
   * In the asset list only: whether the server will let this user delete the
   * asset, move it out of its scope, or rewrite it if it is a text document,
   * by the rule those routes apply.
   */
  canChange?: boolean;
}

/** What kind of record uses an asset. */
export type AssetUseKind =
  | 'map'
  | 'token'
  | 'character'
  | 'characterTemplate'
  | 'creature'
  | 'tokenTemplate'
  | 'campaignSetting'
  | 'vibePeriod';

/**
 * One place an asset is used, from the server's refusal to delete it. `name`
 * and the campaign are null where the viewer may not see the record, and then
 * `count` is how many of that kind are folded into the entry. For a map's
 * tokens `count` is how many tokens carry the picture.
 */
export interface AssetUse {
  kind: AssetUseKind;
  name: string | null;
  campaignId: string | null;
  campaignName: string | null;
  count: number;
}

export interface AssetListResponse {
  assets: Asset[];
  pagination: Pagination;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

// ============================================
// Message & Chat
// ============================================

export interface Message {
  id: string;
  campaignId: string;
  userId: string | null;
  user?: MessageUser;
  type: MessageType;
  content: string;
  metadata: MessageMetadata | null;
  createdAt: string;
}

export interface MessageMetadata {
  /**
   * Free-form per-message payload — a dice breakdown, a `user.joined` action,
   * whatever the sender attached. `unknown` rather than `any` so a reader has to
   * check what it found before using it; the shape genuinely varies by message
   * type and is not worth a discriminated union while only a few types set it.
   */
  [key: string]: unknown;
}

// ============================================
// Dice Roll
// ============================================

export interface DiceRoll {
  id: string;
  campaignId: string;
  /** Null once the roller's account is deleted. */
  userId: string | null;
  expression: string;
  result: number;
  breakdown: DiceRollBreakdown;
  characterName: string | null;
  purpose: string | null;
  rolledAt: string;
}

export interface DiceRollBreakdown {
  expression: string;
  rolls: DiceRollDetail[];
  total: number;
  formula: string;
}

export interface DiceRollDetail {
  type: 'dice' | 'modifier';
  notation?: string;
  count?: number;
  sides?: number;
  results?: number[];
  total?: number;
  kept?: number[];
  value?: number;
}

// ============================================
// Campaign Export/Import
// ============================================

export interface CampaignImportPreview {
  formatVersion: number;
  exportedAt: string;
  exportedFrom: string;
  campaignName: string;
  gameSystem: string;
  mapCount: number;
  tokenCount: number;
  creatureCount: number;
  tokenTemplateCount: number;
  assetCount: number;
  includesAudio: boolean;
  totalSizeBytes: number;
}

/** Something a campaign import left out, and why. */
export interface CampaignImportSkipped {
  kind: 'map' | 'token' | 'creature' | 'tokenTemplate' | 'adventure' | 'asset';
  name: string;
  reason: string;
}

export interface CampaignImportResult {
  campaignId: string;
  campaignName: string;
  /** What was created, which may be fewer than the archive held. */
  mapCount: number;
  tokenCount: number;
  creatureCount: number;
  tokenTemplateCount: number;
  /** What was imported in a changed form, in words. */
  warnings: string[];
  /** What was left out, and why. */
  skipped: CampaignImportSkipped[];
}

// ============================================
// API Request/Response Types
// ============================================

export interface ApiError {
  error: string;
  message: string;
}

export interface ApiResponse<T = unknown> {
  message?: string;
  data?: T;
  [key: string]: unknown;
}

// Login
export interface LoginRequest {
  email: string;
  password: string;
  rememberMe?: boolean;
}

// Register
export interface RegisterRequest {
  email: string;
  password: string;
  displayName: string;
}

// MFA Verify
export interface MFAVerifyRequest {
  token: string;
}

export interface MFALoginVerifyRequest {
  token?: string;
  backupCode?: string;
}

// Password Reset
export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  token: string;
  newPassword: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

// Campaign
export interface CreateCampaignRequest {
  name: string;
  gameSystem?: GameSystem;
  description?: string;
}

export interface UpdateCampaignRequest {
  name?: string;
  gameSystem?: GameSystem | null;
  /** null clears it. */
  description?: string | null;
  status?: CampaignStatus;
  vibeSettings?: VibeSettings;
  spiritLayerEnabled?: boolean;
  spiritLayerStyle?: string;
  chatCooldownEnabled?: boolean;
  chatCooldownSeconds?: number;
  /** Only the switches sent are changed. */
  characterRules?: Partial<CharacterRules>;
}

// Character
export interface CreateCharacterRequest {
  name: string;
  data?: CharacterData;
  tokenImageUrl?: string;
  figure?: Figure | null;
  gameSystem?: GameSystem | null;
  campaignId?: string;
}

export interface UpdateCharacterRequest {
  name?: string;
  data?: CharacterData;
  tokenImageUrl?: string;
  figure?: Figure | null;
  /**
   * The character's `updatedAt` as the sheet was loaded. The server refuses the
   * save with 409 if the character has changed since.
   */
  updatedAt?: string;
}

// Map
export interface CreateMapRequest {
  name: string;
  /** The map's picture. One of this, `baseGround` and `readyScene` is needed. */
  imageUrl?: string;
  /** Start without a picture, covered in this ground. */
  baseGround?: import('@/utils/mapScene').Ground;
  /** Start without a picture from a ready scene, which has its own size. */
  readyScene?: import('@/utils/readyScenes').ReadySceneId;
  width?: number;
  height?: number;
  gridSize?: number;
  feetPerSquare?: number;
  diagonalRule?: 'flat' | 'alternating';
  spiritLayerUrl?: string;
}

export interface UpdateMapRequest {
  name?: string;
  width?: number;
  height?: number;
  gridSize?: number;
  feetPerSquare?: number;
  diagonalRule?: 'flat' | 'alternating';
  imageUrl?: string;
  spiritLayerUrl?: string | null;
  lightingEnabled?: boolean;
  fogEnabled?: boolean;
  globalIllumination?: boolean;
  explorationEnabled?: boolean;
}

// Token
export interface CreateTokenRequest {
  characterId?: string | null;
  name: string;
  imageUrl: string;
  position: Position;
  size?: Size;
  layer?: TokenLayer;
  visible?: boolean;
  controlledBy?: string | null;
  rotation?: number;
  conditions?: string[];
  metadata?: Record<string, unknown>;
  // Token type system
  type?: TokenType;
  disposition?: TokenDisposition | null;
  hp?: TokenHp | null;
  showHpBar?: boolean;
  notes?: string | null;
  initiative?: number | null;
  /** Darkvision in grid squares; 0 = none. DM only on update. */
  sightRadius?: number | null;
  /** Display mode: pog, top-down or full-art. Default: pog */
  displayMode?: TokenDisplayMode;
  figure?: Figure | null;
  facing?: Facing;
  /** NPC stat block, when placing from the creature library or moving a token that has one. */
  statBlock?: NpcStatBlock | null;
  /** The creature template this token came from, if any. */
  creatureTemplateId?: string | null;
  /** DM only: hide what the token is from players who do not control it. */
  obscured?: boolean;
}

export interface UpdateTokenRequest {
  name?: string;
  imageUrl?: string;
  position?: Position;
  size?: Size;
  layer?: TokenLayer;
  visible?: boolean;
  controlledBy?: string | null;
  rotation?: number;
  conditions?: string[];
  metadata?: Record<string, unknown>;
  // Token type system
  type?: TokenType;
  disposition?: TokenDisposition | null;
  hp?: TokenHp | null;
  showHpBar?: boolean;
  notes?: string;
  initiative?: number | null;
  /** Darkvision in grid squares; 0 = none. DM only on update. */
  sightRadius?: number | null;
  displayMode?: TokenDisplayMode;
  /** The DM on any token; a player on one bound to their own character. */
  figure?: Figure | null;
  /** The DM, or the token's controller. */
  facing?: Facing;
  statBlock?: NpcStatBlock | null;
  creatureTemplateId?: string | null;
  /** DM only: hide what the token is from players who do not control it. */
  obscured?: boolean;
}

// ============================================
// WebSocket Event Types
// ============================================

export interface WebSocketEvent<T = unknown> {
  type: string;
  data: T;
  timestamp: string;
}

// Token Movement Events
export interface TokenMoveStartEvent {
  tokenId: string;
  mapId: string; // Required - server validates map belongs to authenticated campaign
}

export interface TokenMoveEvent {
  tokenId: string;
  mapId: string; // Required - server validates map belongs to authenticated campaign
  x: number;
  y: number;
}

export interface TokenMoveEndEvent {
  tokenId: string;
  mapId: string; // Required - server validates map belongs to authenticated campaign
  x: number;
  y: number;
  /** The squares walked there, each next to the one before, when the mover's screen worked them out. Only for looks. */
  path?: Position[];
}

export interface TokenMovedEvent {
  tokenId: string;
  x: number;
  y: number;
  /** Null for anyone but the DM and the mover while the token is obscured. */
  movedBy: string | null;
  /**
   * Set on a frame of a drag still in progress; absent on the drop. A frame is
   * where the token is being carried, not where it stands.
   */
  dragging?: true;
  /** On a drop: the squares walked there, when the mover's screen sent them; otherwise it went straight. */
  path?: Position[];
  /** On a drop: which way the token faces now. Absent for a token sent only as a shape. */
  facing?: Facing;
}

// Dice Roll Events
export interface DiceRollEvent {
  expression: string;
  characterName?: string;
  purpose?: string;
  secret?: boolean;
}

/** The server's answer to a `dice.roll` sent with an acknowledgement: the stored roll's id, or why not. */
export type DiceRollAck = { ok: true; id: string } | { ok: false; error: string };

/** The server's answer to a request that returns nothing but whether it was done. */
export type DoneAck = { ok: true } | { ok: false; error: string };

export interface DiceRolledEvent {
  /**
   * The stored roll's id. Optional because a roll made while the session is
   * paused is evaluated in the browser and never reaches the server, so it has
   * no database row — see DiceRoller's local-roll path. Everything else, live
   * or replayed from history, carries one and dedupes on it.
   */
  id?: string;
  /** Null for a roll whose roller has since deleted their account. */
  userId: string | null;
  userName: string | null;
  characterName: string | null;
  expression: string;
  result: number;
  breakdown: DiceRollBreakdown;
  purpose: string | null;
  timestamp: string;
  secret?: boolean;
  /** What the board shows of it, when the roll is a combat action's. */
  play?: CombatPlay;
}

export interface DiceRolledSecretEvent extends DiceRolledEvent {
  originalRoller: string;
  isAuditView: boolean;
}

// Chat Events
export interface ChatMessageEvent {
  content: string;
  type: MessageType;
  /**
   * The sender's own name for the message, 1 to 64 letters, digits, hyphens
   * or underscores. It comes back on the sender's copy of the broadcast, and
   * a message resent with it is stored and sent once.
   */
  clientId?: string;
}

/** The server's answer to a `chat.message` sent with an acknowledgement. */
export type ChatMessageAck = { ok: true; id: string } | { ok: false; error: string };

/**
 * A system notice. The server sends the row's real id, which is what lets a
 * notice received live be recognised as the same message when history replays
 * it — see ChatPanel's merge.
 */
export interface ChatSystemBroadcast {
  /** What the board shows of it, when it tells of a spell or a feature with no roll. */
  play?: CombatPlay;
  id: string;
  content: string;
  metadata?: MessageMetadata;
  timestamp: string;
}

export interface ChatMessageBroadcast {
  id: string;
  userId: string;
  userName: string;
  content: string;
  type: MessageType;
  timestamp: string;
  /** On the sender's own copy only: the `clientId` it was sent with. */
  clientId?: string;
}

// Session Events
export interface SessionStartedBroadcast {
  sessionId: string;
  sessionNumber: number;
  startedAt: string;
}

export interface SessionPausedBroadcast {
  sessionId: string;
  sessionNumber: number;
}

export interface SessionEndedBroadcast {
  sessionId: string;
  sessionNumber: number;
}

export interface SessionResumedBroadcast {
  sessionId: string;
  sessionNumber: number;
  startedAt: string;
}

// Vibe Events
export interface VibeUpdateEvent {
  period: string;
}

export interface VibeUpdatedBroadcast {
  period: string;
  hue: string;
  filter: string;
  audio?: string;
}

/** The DM saved the vibe periods: the periods as saved, and the vibe they leave in force. */
export interface VibeSettingsUpdatedBroadcast {
  campaignId: string;
  vibeSettings: VibeSettings;
  currentVibe: string | null;
  updatedBy: string;
  timestamp: string;
}

/** The DM saved Campaign Settings (`campaign.settings.updated`): the fields every member's page shows. */
export interface CampaignSettingsUpdatedBroadcast {
  campaignId: string;
  name: string;
  description: string | null;
  gameSystem: GameSystem | null;
  chatCooldownEnabled: boolean;
  chatCooldownSeconds: number;
  characterRules: CharacterRules;
}

// Atmosphere Events
export interface AtmosphereEffectSetEvent {
  effect: string | null;
}

export interface AtmosphereEffectUpdatedBroadcast {
  effect: string | null;
  setBy: string;
  timestamp: string;
}

export interface AtmosphereAudioSetEvent {
  assetId: string | null;
  volume?: number;
  loop?: boolean;
}

export interface AtmosphereAudioUpdatedBroadcast {
  assetId: string | null;
  audioUrl: string | null;
  volume: number;
  loop: boolean;
  setBy: string;
  timestamp: string;
}

// Spirit Layer Events
export interface SpiritLayerToggleEvent {
  visible: boolean;
}

export interface SpiritLayerToggledBroadcast {
  visible: boolean;
  toggledBy: string;
  timestamp: string;
}

export interface SpiritLayerTokenToggledBroadcast {
  mapId: string;
  tokenId: string;
  visible: boolean;
  token?: Token; // Present when visible=true or for DM; minimal data when hidden
  toggledBy: string;
  timestamp: string;
}

// ============================================
// Character HP Events
// ============================================

/** Where a page of chat history stopped, and whether there is more behind it. */
export interface MessagePageInfo {
  limit: number;
  hasMore: boolean;
  /** Send back as `cursor` for the page before this one. Opaque — do not build one. */
  nextCursor: string | null;
}

export interface MessageHistoryPage {
  messages: Message[];
  pagination: MessagePageInfo;
}

export interface HitDiceSpendEvent {
  characterId: string;
  /** Which pool it comes out of — a multiclass character has several. */
  index: number;
}

export interface CharacterHpUpdateEvent {
  characterId: string;
  delta: number;
}

export interface CharacterHpUpdatedBroadcast {
  characterId: string;
  hp: { current: number; max: number; temp: number };
}

/**
 * The DM seat moved to another member. Campaign ownership is a separate thing
 * and does not move with it.
 */
/** Why a connection lost its campaign, as `campaign.access.revoked` says. */
export type AccessRevokedReason = 'removed' | 'campaign-deleted' | 'signed-out';

/**
 * `campaign.access.revoked`: this connection may no longer use its campaign.
 * Declared on the server too (websocket/utils.ts); keepInStep.test.ts there
 * fails if the two differ.
 */
export interface AccessRevoked {
  /** The campaign the connection was in, or null when it had not joined one. */
  campaignId: string | null;
  reason: AccessRevokedReason;
  /** A sentence for the person, shown as it is. */
  message: string;
}

/** A member's role in a campaign changed (`campaign.role.changed`). */
export interface MemberRoleChangedBroadcast {
  campaignId: string;
  userId: string;
  role: CampaignRole;
}

export interface DmTransferredBroadcast {
  campaignId: string;
  /** Null only if the campaign somehow had no DM to demote. */
  previousDmId: string | null;
  newDmId: string;
}

// ============================================
// Initiative Tracker Types
// ============================================

export interface CombatantEntry {
  tokenId: string;
  /** The map the token is on; the server always sends it. */
  mapId: string;
  name: string;
  imageUrl: string;
  initiative: number | null;
  hp: { current: number; max: number; temp: number } | null;
  type: 'player' | 'npc' | 'object';
  disposition: 'friendly' | 'neutral' | 'hostile' | null;
}

/** What the acting combatant has spent of its turn, by the D&D rules. */
export interface TurnState {
  /** Feet of movement spent this turn. */
  movementSpent: number;
  /** Times it has taken the Dash action this turn. */
  dashes: number;
  /** The action taken this turn, by name, or null while it still has one. */
  action: string | null;
  bonusAction: boolean;
  /** Attacks made with the Attack action this turn. */
  attacks: number;
  /** Disengaged with a Bonus Action (Cunning Action, Patient Defense, Step of the Wind): its movement provokes no Opportunity Attacks. */
  disengaged?: boolean;
  /** Moves of half its Speed a feature gave it this turn (Tactical Shift, Withdraw), over its movement. */
  halfMoves?: number;
  /** Feet of movement still to make this turn that provoke no Opportunity Attacks. */
  slip?: number;
  /** Haste's additional action: the attack or the Hide it was taken for, still to make, or `used`. */
  hasted?: 'attack' | 'hide' | 'used';
  /** A Rogue's Steady Aim, taken this turn: Speed 0 until the turn ends, Advantage on its next attack roll (`ready`, then `used`). */
  steadyAim?: 'ready' | 'used';
  /** The death save of this turn is rolled. */
  deathSaved?: true;
}

export interface CombatState {
  active: boolean;
  round: number;
  currentTokenId: string | null;
  combatants: CombatantEntry[];
  /** The acting combatant's turn so far; null when nobody is acting. */
  turn: TurnState | null;
  /** tokenIds whose reaction is spent. */
  reactionsSpent: string[];
  /** tokenIds that took the Dodge action and whose next turn has not started. */
  dodging: string[];
  /** The Opportunity Attacks the acting combatant's movement has offered this turn. */
  opportunities: OpportunityOffer[];
  /** What a weapon's mastery left on a creature: Sap, Slow or Vex, until it is used or runs out. */
  marks: WeaponMark[];
  /** The areas spells left on the map (Spirit Guardians, Moonbeam, Web…), until they end. */
  zones: SpellZone[];
  /** The DM's alone: the dead creatures (tokenIds) whose turns were just passed over, which can be given one. */
  skipped?: string[];
}

/**
 * An area a spell left on a map, as the server keeps it: centred on a square, or round its caster for an Emanation
 * (`center` null). The server rolls its saves; the map draws it.
 */
/** The side of a wall that burns: of a line, the compass side; of a ring, its inside or its outside. */
export type WallSide = 'north' | 'south' | 'east' | 'west' | 'inside' | 'outside';

export interface SpellZone {
  id: string;
  spell: string;
  casterId: string;
  mapId: string;
  shape: 'sphere' | 'cube' | 'cylinder' | 'emanation' | 'wall';
  sizeFeet: number;
  center: { x: number; y: number } | null;
  save: { ability: string; dc: number } | null;
  slotLevel: number;
  spared: string[];
  concentration: boolean;
  endsRound?: number;
  /** A damage type its caster chose in place of the spell's first (Spirit Guardians' Necrotic). */
  damageType?: string;
  /** A wall's squares (Wall of Fire, Blade Barrier, Wall of Force…), or, of any area partly under fog, those a player is told of. */
  cells?: Array<{ x: number; y: number }>;
  /** The squares within 10 feet of Wall of Fire's burning side. */
  hot?: Array<{ x: number; y: number }>;
  /** Each foot moved into a square of it costs this many feet more (1: Difficult Terrain). */
  difficult?: number;
  /** A creature it affects (not its caster, nor those spared) has its Speed halved in it: Spirit Guardians. */
  halvesSpeed?: true;
  /** Nobody moves through its squares: Wall of Force, Stone, Ice. */
  blocks?: true;
}

/** A lasting weapon mastery on a creature, as the server keeps it. */
export interface WeaponMark {
  kind: 'sap' | 'slow' | 'vex' | 'rage' | 'help' | 'ready' | 'condition' | 'recharge' | 'legendary' | 'concentration' | 'reckless' | 'hamstring' | 'stunning' | 'studied' | 'addle' | 'innate' | 'shield' | 'spell' | 'rider' | 'feature';
  attackerId: string;
  targetId: string;
  turnEndsLeft: number;
  /** For a `condition` mark: the condition, and whether it ends as that turn starts or ends, on a repeated save, or with the spell that gave it. */
  condition?: string;
  ends?: 'start' | 'end' | 'save' | 'spell';
  /** For `ends: 'save'`: the save the target repeats at the end of each of its turns. */
  save?: { ability: string; dc: number };
  /** For a `condition` mark a spell gave (its name in `action`): the caster, its map, whether it ends with the caster's concentration, what damage does to it, and the condition a failed repeated save gives in its place (Sleep). */
  spell?: { casterId: string; mapId: string; concentration: boolean; onDamage?: 'end' | 'save' | 'advantage'; then?: string };
  /** For a `recharge` mark: the action spent, until a d6 at the start of the creature's turn gives it back. For a `spell` mark: the spell. */
  action?: string;
  /** For a `spell` mark: what its caster chose (Guidance's skill, Resistance's damage type). */
  detail?: string;
  /** For a `spell` mark: a number it keeps (Heroism's Temporary Hit Points). */
  amount?: number;
}

/** An Opportunity Attack on offer: who may attack whom. Where the target stood is the server's to keep. */
export interface OpportunityOffer {
  attackerId: string;
  targetId: string;
  /** Set when it is not an Opportunity Attack: a Berserker's Retaliation against the creature that damaged it. */
  reason?: 'Retaliation';
}

/** `turn.update`: any of the turn fields, and optionally one combatant's reaction. */
export type TurnUpdateEvent = Partial<TurnState> & { reaction?: { tokenId: string; spent: boolean } };

/** One thing a token can do, as `combat.actions` lists it. */
export interface CombatActionSummary {
  /** Its place in the list, which is how `combat.attack` names it. */
  index: number;
  name: string;
  cost: 'action' | 'bonusAction' | 'reaction' | 'legendary';
  /** What the server can roll for it, or null when it only has text. */
  attack: {
    kind: 'melee' | 'ranged';
    bonus: number;
    reachFeet?: number;
    rangeFeet?: { normal: number; long: number | null };
    damage: string;
  } | null;
  /** For a spell: its level (0 for a cantrip) and the slot levels the caster can cast it with now. */
  spell: { level: number; slotLevels: number[]; noSlot?: true; /** It has a Verbal component. */ verbal?: true; concentration?: true } | null;
  /** The saving throw the server can roll for its targets, or null. */
  save: {
    ability: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
    dc: number;
    halfOnSuccess: boolean;
    damage: string;
    rangeFeet?: number;
    area?: { shape: 'sphere' | 'cone' | 'cube' | 'line' | 'cylinder' | 'emanation'; sizeFeet: number; fromCaster?: true };
    /** The most creatures it can choose, when it chooses them: Abjure Foes, Hold Person. */
    maxTargets?: number;
    /** The conditions a failed save gives, for a spell the server applies them for (Hold Person: Paralyzed). */
    conditions?: string[];
    /** A spell whose caster picks the condition it gives, sent as `condition` (Blindness/Deafness). */
    chooseCondition?: string[];
    /** One creature more for each slot level above the spell's (Hold Person). */
    targetsPerSlot?: true;
  } | null;
  /** The extra attacks the weapon can be made as: Cleave after a hit, or the Light weapon's extra attack. */
  extras?: CombatExtraAttack[];
  /** How many attack rolls one casting makes (Eldritch Blast's beams), when more than one. */
  beams?: number;
  /** A "(Recharge 5–6)" action: the lowest d6 roll that gives it back, and whether it is ready now. */
  recharge?: { min: number; ready: boolean };
  /** A stat block's Multiattack: how many attacks, and which actions (by index) each may be. */
  multiattack?: Array<{ count: number; choices: number[] }>;
  /** A Legendary Action: the uses the creature has a round, and how many it has taken. */
  legendary?: { max: number; used: number };
  /** A stat block's action or Spellcasting spell with uses a day ("2/Day Each"): how many, and how many are left today. */
  perDay?: { max: number; left: number };
  /** A sheet's granted spell cast without a slot (Magic Initiate, a species, Mystic Arcanum): its uses until a Long Rest, and how many are left. */
  perLongRest?: { max: number; left: number };
  /** A healing spell, made with `combat.heal`: what it restores at its own level ("2d8+3") and its range. */
  heal?: { dice: string; rangeFeet: number };
  /** Preserve Life, made with `combat.heal` and `shares`: the Hit Points to divide and how far it reaches. */
  divide?: { pool: number; rangeFeet: number };
  /** Land's Aid: the dice ("2d6") one creature in its area regains, named with `healId` in `combat.save`. */
  areaHeal?: string;
  /** Magic Missile, made with `combat.save` and `darts`: how many darts at its own level, what each deals and its range. */
  darts?: { count: number; damage: string; rangeFeet: number };
  /** What a spell made with `combat.attack` or `combat.save` lets its caster choose as it is cast: a damage type, a command, a curse. */
  choice?: { label: string; options: string[] };
  /** What a spell that is still running lets its caster do now ("Spiritual Weapon: attack again"): no slot. */
  followUp?: true;
  /** It takes no part of the turn: a bead exploded, a sphere a creature ends its turn beside. */
  free?: true;
  /**
   * A spell cast on creatures it chooses (Bless, Haste, Mage Armor, Aid…), made with `combat.heal` and `targetIds`:
   * how many it chooses at its own level and how many more a slot level above, its range, whether it is the caster's
   * alone, and what the caster chooses as it casts (`skill` or `damageType`).
   */
  buff?: { maxTargets: number; perSlotLevel: number; rangeFeet: number; self?: true; choice?: 'skill' | 'damageType' };
  /**
   * A spell made with `combat.cast`: what it does (`text`: the table plays it), how many creatures it chooses and how
   * many more a slot level above, its range, whether it is its caster's alone or never its caster's, whether it is
   * aimed at a square, what is chosen as it is cast, a casting time longer than a turn, whether it can be a Ritual, how
   * long it lasts and its text.
   */
  cast?: {
    kind: string;
    maxTargets: number;
    perSlotLevel: number;
    rangeFeet: number;
    self?: true;
    others?: true;
    point?: true;
    choice?: { label: string; options: string[] };
    longer?: string;
    ritual?: true;
    /** A feature that takes no action (Superior Defense). */
    free?: true;
    duration: string;
    text: string;
  };
  /**
   * A spell that leaves an area on the map, cast with `combat.save`: its shape and size, whether the creatures in it
   * save as it is cast, whether its caster spares creatures (Spirit Guardians), how far its caster can move it
   * (Moonbeam), whether it is round its caster, and whether it is drawn only (Silence, Darkness, Fog Cloud).
   */
  zone?: {
    shape: SpellZone['shape'];
    sizeFeet: number;
    castSave: boolean;
    rangeFeet: number;
    spares?: true;
    movable?: number;
    follows?: true;
    visual?: true;
    /** A wall: a line up to `lineFeet` long or a ring up to `ringFeet` across; `blocks` movement; its caster picks a burning side (`hotSide`). */
    wall?: { lineFeet: number; ringFeet: number; blocks?: true; hotSide?: true };
  };
  /** An Evoker's Sculpt Spells can protect creatures from this spell. */
  sculpt?: boolean;
  /** An Evoker's Overchannel can make this spell deal its maximum damage, with a slot of level 1–5. */
  overchannel?: boolean;
}
export type CombatExtraAttack = 'cleave' | 'light' | 'flurry' | 'horde';
/** A feature the turn can offer, with its rule. */
export interface CombatFeatureOption {
  name: string;
  cost: 'bonusAction' | 'reaction';
  text: string;
}
export type CombatActionsAck =
  | {
      ok: true;
      actions: CombatActionSummary[];
      /** It has cast a spell with a spell slot this turn, which allows one. */
      slotCast?: true;
      /** Attacks the Attack action makes: 2 with Extra Attack. Null for a stat block, whose Multiattack says. */
      attacksPerAction: number | null;
      /** The character's features used with a Bonus Action or a Reaction. */
      features: CombatFeatureOption[];
      /** 10 plus its Wisdom (Perception) bonus, or null when it has neither sheet nor stat block. */
      passivePerception?: number | null;
      /** Class features with a number of uses: Second Wind, Action Surge, Rage. */
      resources?: CombatResource[];
      /** Whether its character holds Heroic Inspiration; null for a token with no character sheet. */
      heroicInspiration?: boolean | null;
      /** The spell it concentrates on, and the concentration spells its sheet has ready. */
      concentration?: string | null;
      concentrationSpells?: string[];
      /** The spells it keeps going, ended by their `id`; `rounds` null for one that lasts until it is dispelled. */
      running?: Array<{ id: string; spell: string; level: number; concentration: boolean; rounds: number | null; detail?: string }>;
      /** A Barbarian's Reckless Attack, decided with the first attack roll of its turn. */
      reckless?: boolean;
      /** A Barbarian's Brutal Strike, on a turn it attacks recklessly. */
      brutalStrike?: boolean;
      /** The Brutal Strike effects it can use, and how many on one hit. */
      brutalEffects?: BrutalEffect[];
      brutalLimit?: 1 | 2;
      /** A Fighter's Tactical Master: the weapons (action indexes) whose mastery Push, Sap or Slow can replace. */
      tacticalMaster?: number[];
      /** A Sorcerer's Metamagic options chosen as a spell is cast. */
      metamagic?: CastingMetamagic[];
      /** How many of them one spell takes: two with Sorcery Incarnate while Innate Sorcery is active. */
      metamagicLimit?: 1 | 2;
      /** A Sorcerer's Font of Magic: the slots it can create with what each costs, and the slot levels it can convert. */
      fontOfMagic?: { create: Array<{ level: number; cost: number }>; convert: number[] } | null;
      /** A Druid's Wild Shape: the Beasts it can take the form of, and the form it is in. */
      wildShapeForms?: string[];
      wildShape?: string | null;
      /** A Rogue's Cunning Strike effects it can use with a Sneak Attack. */
      cunningStrike?: CunningEffect[];
      /** How many of them one Sneak Attack takes: two with Improved Cunning Strike. */
      cunningStrikeLimit?: 1 | 2;
      /** A Paladin's Sacred Weapon: null without the feature; the attack imbued now, by name, or null. */
      sacredWeapon?: { imbued: string | null } | null;
      /** The conditions its Lay on Hands can end, 5 points each. */
      cures?: LayOnHandsCure[];
      /** Font of Inspiration: the spell slot levels a Bard could expend now to regain a use of Bardic Inspiration. */
      fontOfInspiration?: number[];
      /** A Warlock's pact weapons (action indexes), which can deal Necrotic, Psychic or Radiant damage, and whether it has Fiendish Vigor. */
      warlock?: { pactWeapons: number[]; fiendishVigor: boolean } | null;
    }
  | { ok: false; error: string };

export type AttackMode = 'normal' | 'advantage' | 'disadvantage';
/** A Rogue's Cunning Strike effects: Devious Strikes adds Daze, Knock Out and Obscure, a Thief's Supreme Sneak the Stealth Attack. */
export type CunningEffect = 'poison' | 'trip' | 'withdraw' | 'daze' | 'knockOut' | 'obscure' | 'stealth';
/** A Sorcerer's Metamagic chosen as a spell is cast. */
export type CastingMetamagic =
  | 'careful'
  | 'distant'
  | 'extended'
  | 'heightened'
  | 'quickened'
  | 'subtle'
  | 'transmuted'
  | 'twinned';
/** One Metamagic option on a spell: the creatures Careful or Heightened Spell picks, and Transmuted Spell's damage type. */
export interface MetamagicOption {
  option: CastingMetamagic;
  targetIds?: string[];
  damageType?: TransmutedType;
}
/** `also`: the second option on the same spell, while Sorcery Incarnate allows two. */
export interface MetamagicChoice extends MetamagicOption {
  also?: MetamagicOption;
}
/** A Barbarian's Brutal Strike effects; the last two come with Improved Brutal Strike. */
export type BrutalEffect = 'forceful' | 'hamstring' | 'staggering' | 'sundering';
/** What a Fighter's Tactical Master puts in place of a weapon's own mastery. */
export type TacticalMastery = 'Push' | 'Sap' | 'Slow';
/** The damage types Transmuted Spell changes a spell's damage between. */
export type TransmutedType = 'acid' | 'cold' | 'fire' | 'lightning' | 'poison' | 'thunder';
/** `combat.attack`: one attack from one token against another. */
export interface CombatAttackEvent {
  attackerId: string;
  targetId: string;
  action: number;
  mode?: AttackMode;
  slotLevel?: number;
  /** The Opportunity Attack the target's movement offered: the attacker's reaction, not its action. */
  opportunity?: true;
  /** An extra attack the weapon gives on the attacker's turn. */
  extra?: CombatExtraAttack;
  /** The attack the attacker readied against this target, made now with its reaction. */
  readied?: true;
  /** The stat block Legendary Action (by index) this attack is made for: it spends one use. */
  legendary?: number;
  /** Attack recklessly: Advantage on Strength attacks, and attacks against it, until its next turn. */
  reckless?: true;
  /** Brutal Strike: give up Advantage on this Strength attack for an extra die and this effect on a hit. */
  brutal?: BrutalEffect | BrutalEffect[];
  /** Tactical Master: the mastery used in place of the weapon's own. */
  mastery?: TacticalMastery;
  /** Cunning Strike: forgo Sneak Attack dice for this effect, or two of them with Improved Cunning Strike, if Sneak Attack is dealt. */
  cunning?: CunningEffect | CunningEffect[];
  /** A Sorcerer's Metamagic for a spell attack. */
  metamagic?: MetamagicChoice;
  /** A Paladin's Sacred Weapon, used with the Attack action: a use of Channel Divinity imbues this Melee weapon. */
  sacredWeapon?: true;
  /** With a Sacred Weapon: a hit deals Radiant damage instead of the weapon's own type. */
  radiant?: true;
  /** An Evoker's Overchannel: the spell deals its maximum damage. */
  overchannel?: true;
  /** Pact of the Blade: the damage type the pact weapon deals instead of its own. */
  pactDamage?: PactDamageType;
  /** Another ray of the Scorching Ray just cast: no slot, no action. */
  ray?: true;
  /** What the action's `choice` offers. */
  choice?: string;
}
/** The damage types a Warlock's pact weapon can deal by choice. */
export type PactDamageType = 'necrotic' | 'psychic' | 'radiant';
export type CombatAttackAck =
  | { ok: true; summary: string; hit: boolean; critical: boolean; dealt: number; distanceFeet: number; cover: string; reasons: string[]; /** A Counterspell made the spell dissipate. */ countered?: boolean }
  | { ok: false; error: string };

/** `combat.save`: an action that calls for a saving throw, against one or more tokens. */
export interface CombatSaveEvent {
  sourceId: string;
  targetIds: string[];
  action: number;
  slotLevel?: number;
  /** The empty square an area is aimed at, which must be within the action's range. */
  point?: { x: number; y: number };
  /** A Sorcerer's Metamagic, with the creatures Careful or Heightened Spell picks. */
  metamagic?: MetamagicChoice;
  /** Land's Aid: the creature in the area that regains Hit Points. */
  healId?: string;
  /** An Evoker's Sculpt Spells: the other creatures that succeed on the save and take no damage. */
  sculpt?: { targetIds: string[] };
  /** An Evoker's Overchannel: the spell deals its maximum damage. */
  overchannel?: true;
  /** Magic Missile: how many darts strike each of `targetIds`, in the same order. */
  darts?: number[];
  /** Blindness/Deafness: the condition the caster chooses. */
  condition?: 'Blinded' | 'Deafened';
  /** What the action's `choice` offers. */
  choice?: string;
  /** A spell that leaves an area: the creatures Spirit Guardians spares, and its Necrotic damage. */
  zone?: {
    spared?: string[];
    damageType?: 'necrotic';
    /** A wall from `point`: a line to `to`, or a ring of `radiusFeet` round it; `side` burns (Wall of Fire). */
    wall?: { to?: { x: number; y: number }; radiusFeet?: number; side?: WallSide };
  };
}
/** `dc` and `ability` are absent for Magic Missile, which calls for no save. */
export type CombatSaveAck =
  | {
      ok: true;
      summary: string;
      dc?: number;
      ability?: string;
      targets: Array<{ tokenId: string; saved: boolean; total: number | null; dealt: number }>;
      /** Land's Aid: the creature that regained Hit Points, and how many. */
      healed?: { tokenId: string; amount: number };
      /** A Counterspell made the spell dissipate: nobody saved. */
      countered?: boolean;
      /** The area the spell left on the map. */
      zone?: SpellZone;
    }
  | { ok: false; error: string };

/** `combat.zone`: an area a spell left on the map moved (Moonbeam) or removed (the DM). */
export type CombatZoneAck = { ok: true; summary: string } | { ok: false; error: string };

/** `combat.check`: an ability check a token makes: one of a skill, a bare ability, or the Hide action. */
export interface CombatCheckEvent {
  tokenId: string;
  skill?: string;
  ability?: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
  hide?: true;
  /** With `hide`: taken as a Bonus Action through Cunning Action. With `skill: 'sleightOfHand'`: a Thief's Fast Hands. */
  bonusAction?: true;
  dc?: number;
  mode?: AttackMode;
  /** In place of a check: a saving throw with this ability, against `dc`. */
  save?: 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
  /** The DM calls for the roll, and the token's player is asked to make it. */
  ask?: true;
  /** First aid, the Help action on this creature at 0 Hit Points: a Medicine check of DC 10 that makes it Stable. */
  firstAid?: string;
}
export type CombatCheckAck =
  | { ok: true; summary: string; total: number; success: boolean | null; reasons: string[]; hidden: boolean }
  | { ok: false; error: string };

/** `combat.rest`: what a rest gave the character back. */
export type CombatRestAck =
  | { ok: true; summary: string }
  /** `dead`: a Long Rest was refused because the character is dead. `atZero`: it has no Hit Point to start a rest with; the DM may give it all the same. */
  | { ok: false; error: string; dead?: true; atZero?: true };

/** A condition Lay on Hands can end: Poisoned, and the others with Restoring Touch. */
export type LayOnHandsCure = 'Poisoned' | 'Blinded' | 'Charmed' | 'Deafened' | 'Frightened' | 'Paralyzed' | 'Stunned';

/** A class feature with a number of uses, as `combat.actions` gives it. */
export interface CombatResource {
  name: string;
  max: number;
  used: number;
}

/** `combat.feature`: a class feature the server applies when it is used. */
export type CombatFeatureName =
  | 'Second Wind'
  | 'Action Surge'
  | 'Rage'
  | 'End Rage'
  | 'Extend Rage'
  | 'Persistent Rage'
  | 'Bardic Inspiration'
  | 'Channel Divinity'
  | 'Wild Shape'
  | 'Focus Points'
  | 'Sorcery Points'
  | 'Favored Enemy'
  | 'Lay on Hands'
  | 'Cunning Action'
  | 'Flurry of Blows'
  | 'Patient Defense'
  | 'Step of the Wind'
  | 'End Wild Shape'
  | 'Wholeness of Body'
  | 'Steady Aim'
  | 'Wild Resurgence'
  | 'Wild Companion'
  | 'Tireless'
  | "Nature's Veil"
  | 'Font of Magic'
  | 'Innate Sorcery'
  | 'Font of Inspiration'
  | 'Fiendish Vigor'
  | 'Adrenaline Rush'
  | 'Haste'
  | 'Heroic Inspiration'
  | 'Spend Heroic Inspiration';
/** `combat.prompt`: the server asks whether a creature takes a reaction, once a roll is known. */
export interface CombatPrompt {
  promptId: string;
  tokenId: string;
  tokenName: string;
  /** What happened: "Ogre hits Hero with Greatclub for 14 damage." */
  text: string;
  /** The features it may use; the answer is one of them or none. */
  options: string[];
  expiresInMs: number;
}
export type CombatReactAck = { ok: true } | { ok: false; error: string };

export type CombatFeatureAck = { ok: true; summary: string; left: number } | { ok: false; error: string };

/** `combat.stand`: a Prone token got up. */
export type CombatStandAck = { ok: true } | { ok: false; error: string };

/** `combat.help`: the helper distracted the creature for its allies' next attack. */
export type CombatHelpAck = { ok: true; summary: string } | { ok: false; error: string };

/** `combat.undo`: what was undone, and how many actions are left to undo. */
export type CombatUndoAck = { ok: true; summary: string; left: number } | { ok: false; error: string };

/** `combat.heal`: what the healing spell restored. */
export type CombatHealAck =
  | {
      ok: true;
      summary: string;
      /** Absent for a spell cast on creatures it chooses (Bless, Haste, Aid…), which heals nothing. */
      healed?: number;
      /** Preserve Life: what each creature chosen regained. */
      restored?: Array<{ tokenId: string; healed: number }>;
      /** A Counterspell made the spell dissipate. */
      countered?: boolean;
    }
  | { ok: false; error: string };

/** `combat.concentrate`: concentration started on a spell, or ended. */
export type CombatConcentrateAck = { ok: true; summary: string } | { ok: false; error: string };

/** `combat.ready`: the attack is readied for its trigger. */
export type CombatReadyAck = { ok: true; summary: string } | { ok: false; error: string };

/** `combat.fall`: what a fall did to the token that fell. */
export type CombatFallAck =
  | { ok: true; summary: string; feet: number; dealt: number; prone: boolean }
  | { ok: false; error: string };

/** `combat.deathSave`: what a death saving throw came to. */
export type CombatDeathSaveAck =
  | { ok: true; summary: string; natural: number; result: 'continues' | 'stable' | 'dead' | 'revived'; saves: { successes: number; failures: number } }
  | { ok: false; error: string };

export interface InitiativeAddEvent    { tokenId: string; mapId: string; }
export interface InitiativeRemoveEvent { tokenId: string; }
export interface InitiativeSetEvent    { tokenId: string; mapId: string; value: number | null; }
/**
 * `expression` is only a fallback. The server derives initiative from the
 * token's character sheet or stat block, because it is the only side holding
 * either and because some systems (Call of Cthulhu) do not roll for initiative
 * at all. Send one only for a combatant nothing can be derived for.
 */
export interface InitiativeRollEvent   { tokenId: string; mapId: string; expression?: string; characterName?: string; }
export interface InitiativeReorderEvent { orderedTokenIds: string[]; }

// ============================================
// Map Pings — transient "look here" marks
// ============================================

/** Client → server. Coordinates are map pixels, not grid cells. */
export interface MapPingEvent {
  mapId: string;
  x: number;
  y: number;
}

/**
 * Server → all campaign members. Carries only the sender's id — the display
 * name and identity colour are resolved client-side from the roster.
 */
export interface MapPingedBroadcast {
  mapId: string;
  x: number;
  y: number;
  userId: string;
}

// ============================================
// User Preferences (per-user theme + font)
// ============================================

export interface UserPreferences {
  themeId?: string;
  customThemeColors?: {
    primary: string;
    accent: string;
    background: string;
    text: string;
  } | null;
  fontId?: string;
}

// ============================================
// Game System Types
// ============================================

export * from './game-systems';

// ============================================
// D&D character creation (GET/POST /api/campaigns/:campaignId/rules/dnd…)
// ============================================

export type DndAbility = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
export type DndPoints = Partial<Record<DndAbility, number>>;

export interface DndTrait {
  name: string;
  text: string;
  options?: DndTrait[];
}

export interface DndSpecies {
  id: string;
  name: string;
  creatureType: string;
  size: string;
  speedFeet: number;
  traits: DndTrait[];
  tables?: Record<string, Array<Record<string, string>>>;
  /**
   * A species whose lineage or legacy gives spells: by the option chosen ('' for none yet), each spell, the
   * character level it comes at, and its casts without a slot a Long Rest ('proficiency': the Proficiency Bonus).
   */
  spellsByLineage?: Record<string, Array<{ level: number; spell: string; source: string; freeCasts: number | 'proficiency' }>>;
}

export interface DndBackground {
  id: string;
  name: string;
  /** The three ability scores it names, in full: "Strength". */
  abilityScores: string[];
  feat: string;
  skillProficiencies: string[];
  toolProficiency: string;
  equipment: string;
  /** The packages its starting equipment offers, read from `equipment`. */
  startingEquipment?: DndEquipmentPackage[];
}

/** One option of a class's or a background's starting equipment: "(A) Greataxe, 4 Handaxes, …, and 15 GP". */
export interface DndEquipmentPackage {
  /** "A", "B" or "C". */
  option: string;
  items: Array<{ name: string; quantity: number; weapon?: string; armor?: string; notes?: string }>;
  gold: number;
  /** As the document prints it. */
  text: string;
}

/** What a class's Spellcasting lets its character choose, by class level (level 1 first). */
export interface DndClassSpellcasting {
  cantrips: number[];
  prepared: number[];
  /** The highest level of spell the class has slots for. */
  maxSpellLevel: number[];
  /** A Wizard's spellbook size; null for the other classes. */
  spellbook: number[] | null;
  /** Spells its features always prepare, and the class level each comes at. */
  alwaysPrepared: Array<{ level: number; spell: string }>;
  /** A Circle of the Land Druid's spells by land ("Arid"), and the Druid level each comes at. */
  landSpells?: Record<string, Array<{ level: number; spell: string }>> | null;
  /** A Warlock's Mystic Arcanum: the class level each comes at and the level of its spell. */
  mysticArcanum?: Array<{ level: number; spellLevel: number }> | null;
}

/** A spell of the reference document, as the builder and the sheet editor offer it. */
export interface DndSpellSummary {
  /** The name in lower case with hyphens: "fire-bolt". */
  id: string;
  name: string;
  /** 0 for a cantrip. */
  level: number;
  classes: string[];
  school: string;
  castingTime: string;
  ritual: boolean;
  concentration: boolean;
}

/** The same spell with its text, which is asked for a spell at a time. */
export interface DndSpell extends DndSpellSummary {
  range: string;
  components: string[];
  material: string | null;
  duration: string;
  /** A paragraph at a time. */
  description: string[];
  higherLevels: string | null;
}

/** The lists of a stat block whose entries combat reads. */
export type DndActionList = 'actions' | 'bonusActions' | 'reactions' | 'legendaryActions';

/** What combat makes of one entry of a stat block. */
export interface DndActionReading {
  /** False when the server resolves nothing of it. */
  resolved: boolean;
  summary: string;
  /** What its text says that is left to the table, a sentence each. */
  left: string[];
}

export interface DndFeat {
  id: string;
  name: string;
  category: 'Origin' | 'General' | 'Fighting Style' | 'Epic Boon';
  prerequisite: string | null;
  description: string;
  benefits: DndTrait[];
  repeatable: string | null;
  /** The ability score points the feat itself gives under this campaign's rules, or null. */
  abilityPoints: { total: number; among: DndAbility[]; cap: number } | null;
}

/** What a level gives towards feats and ability scores. */
export interface DndImprovement {
  level: number;
  kind: 'both' | 'feat' | 'epicBoon';
  /** Points beside the feat's own: 2 to one score or 1 to two. */
  abilityPoints: number;
}

export interface DndClassSummary {
  id: string;
  name: string;
  coreTraits: Record<string, string>;
  hitDie: number;
  savingThrows: DndAbility[];
  caster: 'full' | 'half' | 'pact' | null;
  skillChoices: { count: number; among: string[] | 'any' };
  featuresByLevel: string[][];
  subclass: string;
  improvements: DndImprovement[];
  startingEquipment?: DndEquipmentPackage[];
  /** How many kinds of weapons its Weapon Mastery covers, by level; all 0 without the feature. */
  weaponMastery?: number[];
  /** Null for a class that casts no spells. */
  spellcasting?: DndClassSpellcasting | null;
}

/** One option of a choice a feature gives, and the name the sheet gets for it. */
export interface DndFeatureOption {
  /** What the form shows and the build takes: "Divine Strike". */
  label: string;
  /** The feature name the server reads the option from: "Blessed Strikes: Divine Strike (Cleric 7)". None for a `grants` choice. */
  name?: string;
  /** What it is a variant of: "Agonizing Blast" for each of its cantrips. */
  group?: string;
  /** Whether more than one option of the group can be taken. */
  repeatable?: boolean;
  /** The class level it needs. */
  minLevel?: number;
  /** The group of another option that must be taken with it. */
  needs?: string;
  /** Cantrips of the class's list it adds to the class table's: a Thaumaturge's one. */
  cantrips?: number;
  /** Training it adds to the classes' Core Traits: a Protector's "Martial weapons". */
  training?: { armor?: string; weapons?: string };
}

/** A choice a class feature, a feat or a species gives: Blessed Strikes, Metamagic, a Dragonborn's ancestor. */
export interface DndFeatureChoice {
  id: string;
  title: string;
  class?: string;
  feat?: string;
  species?: string;
  /** The class level it first comes at. */
  level: number;
  /** How many options a character has taken by each level, level 1 first. */
  counts: number[];
  /** Whether an option renames the feature that gives it, is listed beside it, follows the species as `race`, or gives a skill, a spell or the like (`grants`). */
  writes: 'renames' | 'adds' | 'race' | 'grants';
  /** The feature a `renames` choice renames. */
  feature?: string;
  /** False when the build works it out from another choice. */
  asked: boolean;
  options: DndFeatureOption[];
}

export interface DndRulesCatalogue {
  source: string;
  characterRules: CharacterRules;
  species: DndSpecies[];
  backgrounds: DndBackground[];
  feats: DndFeat[];
  classes: DndClassSummary[];
  /** The options features make a character choose, with the name each is written under. */
  featureChoices?: DndFeatureChoice[];
  /** The spells of the reference document, for the classes' lists. */
  spells?: DndSpellSummary[];
}

export type DndRuleBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'table'; title?: string; head: string[][]; rows: string[][] }
  | { type: 'sidebar'; title: string; paragraphs: string[] };

/** One heading of the rules of play, with what stands under it. */
export interface DndRuleSection {
  id: string;
  chapter: string;
  /** As the document heads it: "Dodge [Action]", "Prone [Condition]". */
  title: string;
  /** 1 for a chapter, down to 4 for a glossary entry. */
  level: number;
  /** The headings it sits under, ending in its own. */
  path: string[];
  blocks: DndRuleBlock[];
}

export interface DndRulesReference {
  source: string;
  license: string;
  sections: DndRuleSection[];
}

export interface DndCharacterChoices {
  name: string;
  species: string;
  background: string;
  /** One class, or two for a gestalt character. */
  classes: string[];
  level: number;
  /** The six scores before anything is added, each 3 to 18. */
  abilityScores: Record<DndAbility, number>;
  backgroundIncreases: DndPoints;
  originFeat: string;
  skills: string[];
  improvements: Array<{ level: number; feat: string; featPoints?: DndPoints; abilityPoints?: DndPoints }>;
  /** By choice id, the labels of the options taken. */
  featureChoices?: Record<string, string[]>;
  /** The option letters of the first class's and the background's starting equipment. */
  equipment?: { class: string; background: string };
  /** The kinds of weapons carried whose mastery property the character uses. */
  masteries?: string[];
  /** Each casting class's cantrips and prepared spells, a Wizard's spellbook and a Warlock's Mystic Arcanum. */
  spells?: Array<{ class: string; cantrips?: string[]; prepared?: string[]; spellbook?: string[]; mysticArcanum?: string[] }>;
  /** For each Magic Initiate taken: its list, the ability its spells use, two cantrips and a level 1 spell. */
  magicInitiate?: Array<{ list: string; ability: 'int' | 'wis' | 'cha'; cantrips: string[]; spell: string }>;
  /** The ability the species' spells are cast with. */
  speciesSpellAbility?: 'int' | 'wis' | 'cha';
}

/** One option of a question the server puts. */
export interface DndQuestionOption {
  value: string;
  label: string;
  /** What helps to choose: a spell's level and school, what a feat needs. */
  hint?: string;
  /** The rule's own text of the option. */
  detail?: string;
  /** Why it cannot be taken now. */
  disabled?: string;
}

/** Something a character has to choose, as the server works it out: in the builder, or on gaining a level. */
export interface DndQuestion {
  id: string;
  title: string;
  text?: string;
  /** How many answers it needs, and how many it takes. */
  min: number;
  max: number;
  /** How many times one option can be taken: ability score points. */
  repeat?: number;
  options: DndQuestionOption[];
  picked: string[];
}

/** By question id, the values picked. */
export type DndAnswers = Record<string, string[]>;

export interface DndBuildQuestion extends DndQuestion {
  section: 'species' | 'background' | 'features' | 'feats' | 'equipment' | 'spells';
  /** What gives it: "Rogue 1", "Elf". */
  from: string;
}

/** What the builder's form holds, for the questions it still asks. */
export interface DndBuildDraft {
  species: string;
  background: string;
  classes: string[];
  level: number;
  originFeat: string;
  skills: string[];
  /** The feats taken at levels. */
  feats: string[];
  equipment: { class: string; background: string };
  answers: DndAnswers;
}

export interface DndBuildQuestions {
  questions: DndBuildQuestion[];
  errors: string[];
  /** The parts of the choices the answers make. */
  choices: Pick<DndCharacterChoices, 'featureChoices' | 'masteries' | 'spells' | 'magicInitiate' | 'speciesSpellAbility'>;
}

/** One line of what a level changes on the sheet. */
export interface DndLevelChange {
  kind: 'number' | 'feature' | 'spell' | 'proficiency' | 'resource';
  label: string;
  from?: string;
  to?: string;
  /** The rule's own text, for a feature. */
  text?: string;
  /** It is taken out, not put in. */
  removed?: boolean;
}

/** What a character's next level asks and changes, with the answers given so far. */
export interface DndLevelPreview {
  level: number;
  questions: DndQuestion[];
  errors: string[];
  /** The titles of the questions still open. */
  open: string[];
  changes: DndLevelChange[];
  /** What the player has to look at on the sheet. */
  notes: string[];
  /** Nothing is open or wrong: the level can be saved. */
  ready: boolean;
  /** The version of the character it was worked out from. */
  updatedAt: string;
  /** The character is in a running fight; `mayDuringFight` when this person can level it all the same. */
  inFight: boolean;
  mayDuringFight: boolean;
}

export interface DndLevelGained {
  character: Character;
  level: number;
  changes: DndLevelChange[];
  notes: string[];
  rolled?: { die: number; result: number };
}

export interface DndBuildSummary {
  scores: Record<DndAbility, number>;
  hitPoints: number;
  proficiencyBonus: number;
  feats: string[];
}
