import * as z from 'zod';

export const NonEmptyIdSchema = z.string().min(1).max(128);

export const SpaceIdSchema = NonEmptyIdSchema;
export const EntityIdSchema = NonEmptyIdSchema;
export const InstanceIdSchema = NonEmptyIdSchema;
export const GoalIdSchema = NonEmptyIdSchema;
export const TileIdSchema = NonEmptyIdSchema;
export const ColorIdSchema = z.string().min(1).max(64);

export const DirectionSchema = z.enum(['UP', 'DOWN', 'LEFT', 'RIGHT']);
export const LevelCategorySchema = z.enum(['official', 'community', 'competitive']);
export const SolvabilityStatusSchema = z.enum(['unverified', 'author_tested', 'verified']);
export const LevelVisibilitySchema = z.enum(['private', 'friends', 'public']);
export const EngineModeSchema = z.enum(['normal', 'competitive']);
export const EngineStatusSchema = z.enum(['playing', 'solved']);
export const ReplayCompressionCodecSchema = z.enum(['gzip', 'zstd']);
export const ProceduralDifficultySchema = z.enum(['intro', 'standard', 'advanced', 'paradox']);

export const Sha256HexSchema = z
  .string()
  .regex(/^[0-9a-f]{64}$/, 'Expected 64-character lowercase SHA-256 hex digest');

export const SemVerSchema = z
  .string()
  .regex(/^\d+\.\d+\.\d+$/, 'Expected SemVer string in MAJOR.MINOR.PATCH format');

export const IsoDateTimeSchema = z.iso.datetime({ offset: true });
export const IsoDateSchema = z.iso.date();

export const GridPosSchema = z.strictObject({
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
});

export const OpeningsSchema = z.strictObject({
  UP: z.boolean(),
  DOWN: z.boolean(),
  LEFT: z.boolean(),
  RIGHT: z.boolean(),
});

export type SpaceId = z.infer<typeof SpaceIdSchema>;
export type EntityId = z.infer<typeof EntityIdSchema>;
export type InstanceId = z.infer<typeof InstanceIdSchema>;
export type GoalId = z.infer<typeof GoalIdSchema>;
export type TileId = z.infer<typeof TileIdSchema>;
export type ColorId = z.infer<typeof ColorIdSchema>;

export type Direction = z.infer<typeof DirectionSchema>;
export type LevelCategory = z.infer<typeof LevelCategorySchema>;
export type SolvabilityStatus = z.infer<typeof SolvabilityStatusSchema>;
export type LevelVisibility = z.infer<typeof LevelVisibilitySchema>;
export type EngineMode = z.infer<typeof EngineModeSchema>;
export type EngineStatus = z.infer<typeof EngineStatusSchema>;
export type ReplayCompressionCodec = z.infer<typeof ReplayCompressionCodecSchema>;
export type ProceduralDifficulty = z.infer<typeof ProceduralDifficultySchema>;
export type GridPos = z.infer<typeof GridPosSchema>;
export type Openings = z.infer<typeof OpeningsSchema>;
