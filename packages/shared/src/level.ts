import * as z from 'zod';
import {
  ColorIdSchema,
  EngineModeSchema,
  EntityIdSchema,
  GoalIdSchema,
  GridPosSchema,
  InstanceIdSchema,
  LevelCategorySchema,
  NonEmptyIdSchema,
  SolvabilityStatusSchema,
  SpaceIdSchema,
  TileIdSchema,
} from './primitives.js';

export const EngineLimitsSchema = z.strictObject({
  maxGridWidth: z.number().int().positive(),
  maxGridHeight: z.number().int().positive(),
  maxSpaces: z.number().int().positive(),
  maxContainmentDepth: z.number().int().positive(),
  maxEntitiesPerSpace: z.number().int().positive(),
  maxReferencesPerSpace: z.number().int().positive().nullable(),
  maxResolutionStepsPerMove: z.number().int().positive(),
});

export const PartialEngineLimitsSchema = EngineLimitsSchema.partial();

export const GoalKindSchema = z.enum(['box', 'colored', 'player']);

export const GoalDefinitionSchema = z
  .strictObject({
    goalId: GoalIdSchema,
    position: GridPosSchema,
    kind: GoalKindSchema,
    requiredColor: ColorIdSchema.nullable(),
    required: z.boolean(),
  })
  .superRefine((goal, ctx) => {
    if (goal.kind === 'colored' && goal.requiredColor === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['requiredColor'],
        message: 'Colored goal requires a non-null requiredColor',
      });
    }
    if (goal.kind !== 'colored' && goal.requiredColor !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['requiredColor'],
        message: 'Only colored goals may specify requiredColor',
      });
    }
  });

export const SpecialTileDefinitionSchema = z.strictObject({
  tileId: TileIdSchema,
  position: GridPosSchema,
  tileType: z.string().min(1).max(64),
  config: z.record(z.string(), z.unknown()),
});

export const SpaceDefinitionSchema = z.strictObject({
  spaceId: SpaceIdSchema,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  walls: z.array(GridPosSchema),
  goals: z.array(GoalDefinitionSchema),
  specialTiles: z.array(SpecialTileDefinitionSchema),
  themeColor: ColorIdSchema.nullable().optional(),
});

export const BoxContainerPropsSchema = z.strictObject({
  instanceId: InstanceIdSchema,
  targetSpaceId: SpaceIdSchema,
  color: ColorIdSchema.nullable(),
  immovable: z.boolean().optional(),
  flipH: z.boolean().optional(),
  flipV: z.boolean().optional(),
});

const InitialContainmentStackSchema = z.array(InstanceIdSchema).optional();

export const PlayerEntityDefinitionSchema = z.strictObject({
  entityId: EntityIdSchema,
  kind: z.literal('player'),
  spaceId: SpaceIdSchema,
  position: GridPosSchema,
  initialContainmentStack: InitialContainmentStackSchema,
});

export const SolidBoxEntityDefinitionSchema = z.strictObject({
  entityId: EntityIdSchema,
  kind: z.literal('solid_box'),
  spaceId: SpaceIdSchema,
  position: GridPosSchema,
  initialContainmentStack: InitialContainmentStackSchema,
});

export const ColoredBoxEntityDefinitionSchema = z.strictObject({
  entityId: EntityIdSchema,
  kind: z.literal('colored_box'),
  spaceId: SpaceIdSchema,
  position: GridPosSchema,
  color: ColorIdSchema,
  initialContainmentStack: InitialContainmentStackSchema,
});

export const SwapBoxEntityDefinitionSchema = z.strictObject({
  entityId: EntityIdSchema,
  kind: z.literal('swap_box'),
  spaceId: SpaceIdSchema,
  position: GridPosSchema,
  color: ColorIdSchema.nullable().optional(),
  initialContainmentStack: InitialContainmentStackSchema,
});

export const ContainerBoxEntityDefinitionSchema = z.strictObject({
  entityId: EntityIdSchema,
  kind: z.literal('container_box'),
  spaceId: SpaceIdSchema,
  position: GridPosSchema,
  instanceId: InstanceIdSchema,
  targetSpaceId: SpaceIdSchema,
  color: ColorIdSchema.nullable(),
  immovable: z.boolean().optional(),
  flipH: z.boolean().optional(),
  flipV: z.boolean().optional(),
  initialContainmentStack: InitialContainmentStackSchema,
});

export const RecursiveBoxEntityDefinitionSchema = z.strictObject({
  entityId: EntityIdSchema,
  kind: z.literal('recursive_box'),
  spaceId: SpaceIdSchema,
  position: GridPosSchema,
  instanceId: InstanceIdSchema,
  targetSpaceId: SpaceIdSchema,
  color: ColorIdSchema.nullable(),
  immovable: z.boolean().optional(),
  flipH: z.boolean().optional(),
  flipV: z.boolean().optional(),
  initialContainmentStack: InitialContainmentStackSchema,
});

export const InfinityBoxEntityDefinitionSchema = z.strictObject({
  entityId: EntityIdSchema,
  kind: z.literal('infinity_box'),
  spaceId: SpaceIdSchema,
  position: GridPosSchema,
  instanceId: InstanceIdSchema,
  targetSpaceId: SpaceIdSchema,
  color: ColorIdSchema.nullable(),
  immovable: z.boolean().optional(),
  flipH: z.boolean().optional(),
  flipV: z.boolean().optional(),
  initialContainmentStack: InitialContainmentStackSchema,
});

export const EpsilonBoxEntityDefinitionSchema = z.strictObject({
  entityId: EntityIdSchema,
  kind: z.literal('epsilon_box'),
  spaceId: SpaceIdSchema,
  position: GridPosSchema,
  instanceId: InstanceIdSchema,
  color: ColorIdSchema.nullable(),
  immovable: z.boolean().optional(),
  flipH: z.boolean().optional(),
  flipV: z.boolean().optional(),
  initialContainmentStack: InitialContainmentStackSchema,
});

export const EntityDefinitionSchema = z.discriminatedUnion('kind', [
  PlayerEntityDefinitionSchema,
  SolidBoxEntityDefinitionSchema,
  ColoredBoxEntityDefinitionSchema,
  SwapBoxEntityDefinitionSchema,
  ContainerBoxEntityDefinitionSchema,
  RecursiveBoxEntityDefinitionSchema,
  InfinityBoxEntityDefinitionSchema,
  EpsilonBoxEntityDefinitionSchema,
]);

export const EntityKindSchema = z.enum([
  'player',
  'solid_box',
  'colored_box',
  'swap_box',
  'container_box',
  'recursive_box',
  'infinity_box',
  'epsilon_box',
]);

export const LevelDefinitionSchema = z.strictObject({
  levelId: NonEmptyIdSchema,
  levelSchemaVersion: z.number().int().positive(),
  title: z.string().min(1).max(120),
  category: LevelCategorySchema,
  solvabilityStatus: SolvabilityStatusSchema,
  defaultTimeLimitMs: z.number().int().positive(),
  rootSpaceId: SpaceIdSchema,
  limits: PartialEngineLimitsSchema.optional(),
  spaces: z.array(SpaceDefinitionSchema).min(1),
  entities: z.array(EntityDefinitionSchema).min(1),
});

export const EngineModeConfigSchema = z.strictObject({
  mode: EngineModeSchema,
  maxUndoCount: z.number().int().nonnegative().optional(),
  limits: PartialEngineLimitsSchema.optional(),
});

export const ValidationRuleNumberSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
  z.literal(7),
]);

export const ValidationSeveritySchema = z.enum(['error', 'warning']);

export const ValidationIssueSchema = z.strictObject({
  rule: ValidationRuleNumberSchema,
  severity: ValidationSeveritySchema,
  code: z.string().min(1),
  message: z.string().min(1),
  path: z.string().min(1).optional(),
});

export const LevelValidationMetricsSchema = z.strictObject({
  spaceCount: z.number().int().nonnegative(),
  entityCount: z.number().int().nonnegative(),
  maxAcyclicDepth: z.number().int().nonnegative(),
  cyclicSpaceIds: z.array(SpaceIdSchema),
});

export const LevelValidationResultSchema = z.strictObject({
  valid: z.boolean(),
  errors: z.array(ValidationIssueSchema),
  warnings: z.array(ValidationIssueSchema),
  metrics: LevelValidationMetricsSchema,
});

export type EngineLimits = z.infer<typeof EngineLimitsSchema>;
export type PartialEngineLimits = z.infer<typeof PartialEngineLimitsSchema>;
export type GoalKind = z.infer<typeof GoalKindSchema>;
export type GoalDefinition = z.infer<typeof GoalDefinitionSchema>;
export type SpecialTileDefinition = z.infer<typeof SpecialTileDefinitionSchema>;
export type SpaceDefinition = z.infer<typeof SpaceDefinitionSchema>;
export type BoxContainerProps = z.infer<typeof BoxContainerPropsSchema>;
export type EntityDefinition = z.infer<typeof EntityDefinitionSchema>;
export type EntityKind = z.infer<typeof EntityKindSchema>;
export type LevelDefinition = z.infer<typeof LevelDefinitionSchema>;
export type EngineModeConfig = z.infer<typeof EngineModeConfigSchema>;
export type ValidationRuleNumber = z.infer<typeof ValidationRuleNumberSchema>;
export type ValidationSeverity = z.infer<typeof ValidationSeveritySchema>;
export type ValidationIssue = z.infer<typeof ValidationIssueSchema>;
export type LevelValidationMetrics = z.infer<typeof LevelValidationMetricsSchema>;
export type LevelValidationResult = z.infer<typeof LevelValidationResultSchema>;
