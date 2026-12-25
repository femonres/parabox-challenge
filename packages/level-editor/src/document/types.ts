import type {
  ColorId,
  EntityDefinition,
  EntityId,
  GoalDefinition,
  GoalId,
  GridPos,
  InstanceId,
  LevelCategory,
  LevelDefinition,
  PartialEngineLimits,
  SolvabilityStatus,
  SpaceId,
  SpecialTileDefinition,
  TileId,
} from '@parabox/shared';

export interface EditorHistorySnapshot {
  readonly level: LevelDefinition;
  readonly selectedSpaceId: SpaceId;
}

export interface EditorDocument {
  readonly level: LevelDefinition;
  readonly selectedSpaceId: SpaceId;
  readonly past: ReadonlyArray<EditorHistorySnapshot>;
  readonly future: ReadonlyArray<EditorHistorySnapshot>;
  readonly maxHistory: number;
  readonly dirty: boolean;
}

export interface EditorDocumentOptions {
  readonly selectedSpaceId?: SpaceId;
  readonly maxHistory?: number;
}

export type EditorCommand =
  | {
      readonly type: 'update_metadata';
      readonly title?: string;
      readonly category?: LevelCategory;
      readonly solvabilityStatus?: SolvabilityStatus;
      readonly defaultTimeLimitMs?: number;
      readonly limits?: PartialEngineLimits;
    }
  | {
      readonly type: 'select_space';
      readonly spaceId: SpaceId;
    }
  | {
      readonly type: 'add_space';
      readonly spaceId: SpaceId;
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly type: 'resize_space';
      readonly spaceId: SpaceId;
      readonly width: number;
      readonly height: number;
    }
  | {
      readonly type: 'remove_space';
      readonly spaceId: SpaceId;
    }
  | {
      readonly type: 'set_wall';
      readonly spaceId: SpaceId;
      readonly position: GridPos;
      readonly present: boolean;
    }
  | {
      readonly type: 'upsert_goal';
      readonly spaceId: SpaceId;
      readonly goal: GoalDefinition;
    }
  | {
      readonly type: 'remove_goal';
      readonly spaceId: SpaceId;
      readonly goalId: GoalId;
    }
  | {
      readonly type: 'upsert_special_tile';
      readonly spaceId: SpaceId;
      readonly tile: SpecialTileDefinition;
    }
  | {
      readonly type: 'remove_special_tile';
      readonly spaceId: SpaceId;
      readonly tileId: TileId;
    }
  | {
      readonly type: 'upsert_entity';
      readonly entity: EntityDefinition;
    }
  | {
      readonly type: 'remove_entity';
      readonly entityId: EntityId;
    }
  | {
      readonly type: 'update_container_props';
      readonly entityId: EntityId;
      readonly kind?: 'container_box' | 'recursive_box' | 'infinity_box' | 'epsilon_box';
      readonly targetSpaceId?: SpaceId;
      readonly color?: ColorId | null;
      readonly immovable?: boolean;
      readonly flipH?: boolean;
      readonly flipV?: boolean;
    }
  | {
      readonly type: 'set_space_theme_color';
      readonly spaceId: SpaceId;
      readonly themeColor: ColorId | null;
    }
  | {
      readonly type: 'set_entity_initial_stack';
      readonly entityId: EntityId;
      readonly initialContainmentStack?: ReadonlyArray<InstanceId>;
    }
  | {
      readonly type: 'replace_level';
      readonly level: LevelDefinition;
    };

export interface EditorCommandResult {
  readonly ok: boolean;
  readonly document: EditorDocument;
  readonly error?: string;
}
