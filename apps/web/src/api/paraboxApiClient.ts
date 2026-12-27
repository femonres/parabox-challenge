import {
  ApiErrorResponseSchema,
  ArchiveLevelResponseSchema,
  CreateLevelRequestSchema,
  CreatePrivateChallengeRequestSchema,
  DailyChallengeResponseSchema,
  FriendEntrySchema,
  FriendsPageSchema,
  HealthResponseSchema,
  LeaderboardPageSchema,
  LevelDetailResponseSchema,
  LevelsPageSchema,
  MultiplayerRoomsPageSchema,
  PrivateChallengeDetailResponseSchema,
  PrivateChallengeResponseSchema,
  PublicProfileSchema,
  PublishLevelRequestSchema,
  PublishLevelResponseSchema,
  ReplayResponseSchema,
  RespondFriendRequestSchema,
  SendFriendRequestSchema,
  StartAttemptRequestSchema,
  StartAttemptResponseSchema,
  SubmitSolutionRequestSchema,
  SubmitSolutionResponseSchema,
  UpdateLevelRequestSchema,
  UpdateProfileRequestSchema,
  type ApiErrorCode,
  type ArchiveLevelResponse,
  type CreateLevelRequest,
  type CreatePrivateChallengeRequest,
  type DailyChallengeResponse,
  type FriendEntry,
  type FriendsPage,
  type FriendshipStatus,
  type HealthResponse,
  type LeaderboardPage,
  type LeaderboardScope,
  type LevelCategory,
  type LevelDetailResponse,
  type LevelsPage,
  type LevelVisibility,
  type MultiplayerRoomsPage,
  type PrivateChallengeDetailResponse,
  type PrivateChallengeResponse,
  type PublicProfile,
  type PublishLevelRequest,
  type PublishLevelResponse,
  type ReplayResponse,
  type RespondFriendRequest,
  type StartAttemptRequest,
  type StartAttemptResponse,
  type SubmitSolutionRequest,
  type SubmitSolutionResponse,
  type UpdateLevelRequest,
  type UpdateProfileRequest,
} from '@parabox/shared';

interface SafeParseIssue {
  readonly path: ReadonlyArray<PropertyKey>;
  readonly message: string;
}

interface SafeParseSchema<TOutput> {
  safeParse(input: unknown):
    | { readonly success: true; readonly data: TOutput }
    | { readonly success: false; readonly error: { readonly issues: ReadonlyArray<SafeParseIssue> } };
}

export type ClientErrorCode = ApiErrorCode | 'NETWORK_ERROR' | 'INVALID_RESPONSE';

export interface ParaboxApiErrorInit {
  readonly status: number;
  readonly code: ClientErrorCode;
  readonly message: string;
  readonly requestId?: string;
  readonly details?: Readonly<Record<string, unknown>>;
  readonly retryAfterSeconds?: number;
}

export class ParaboxApiError extends Error {
  public readonly status: number;
  public readonly code: ClientErrorCode;
  public readonly requestId?: string;
  public readonly details?: Readonly<Record<string, unknown>>;
  public readonly retryAfterSeconds?: number;

  constructor(init: ParaboxApiErrorInit) {
    super(init.message);
    this.name = 'ParaboxApiError';
    this.status = init.status;
    this.code = init.code;
    if (init.requestId !== undefined) {
      this.requestId = init.requestId;
    }
    if (init.details !== undefined) {
      this.details = init.details;
    }
    if (init.retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = init.retryAfterSeconds;
    }
  }
}

export interface ParaboxApiClientOptions {
  readonly baseUrl?: string;
  readonly token?: string;
  readonly fetchImpl?: typeof fetch;
}

export interface ListLevelsParams {
  readonly cursor?: string;
  readonly limit?: number;
  readonly category?: LevelCategory;
  readonly visibility?: LevelVisibility;
  readonly mine?: boolean;
}

export interface LeaderboardParams {
  readonly scope?: LeaderboardScope;
  readonly cursor?: string;
  readonly limit?: number;
}

export interface ListFriendsParams {
  readonly status?: FriendshipStatus;
  readonly cursor?: string;
  readonly limit?: number;
}

export interface CursorParams {
  readonly cursor?: string;
  readonly limit?: number;
}

export interface BrowserLocationLike {
  readonly protocol: string;
  readonly hostname: string;
}

function formatHostnameForUrl(hostname: string): string {
  return hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname;
}

export function getDefaultApiBaseUrl(locationOverride?: BrowserLocationLike | null): string {
  const configured = import.meta.env?.VITE_API_URL;
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured.trim();
  }
  const loc =
    locationOverride !== undefined
      ? locationOverride
      : typeof window !== 'undefined'
        ? window.location
        : null;
  const hostname = loc?.hostname?.trim() ?? '';
  if (
    hostname.length > 0 &&
    hostname !== 'localhost' &&
    hostname !== '127.0.0.1' &&
    hostname !== '::1' &&
    hostname !== '[::1]'
  ) {
    const protocol = loc?.protocol === 'https:' ? 'https:' : 'http:';
    return `${protocol}//${formatHostnameForUrl(hostname)}:3001/api/v1`;
  }
  return 'http://127.0.0.1:3001/api/v1';
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

function parseRetryAfterSeconds(headerValue: string | null): number | undefined {
  if (!headerValue) {
    return undefined;
  }
  const trimmed = headerValue.trim();
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number.parseInt(trimmed, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
  }
  const targetMs = Date.parse(trimmed);
  if (Number.isFinite(targetMs)) {
    const diffSec = Math.ceil((targetMs - Date.now()) / 1000);
    return Math.max(0, diffSec);
  }
  return undefined;
}

function fallbackErrorCodeForStatus(status: number): ApiErrorCode {
  switch (status) {
    case 400:
      return 'VALIDATION_ERROR';
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 413:
      return 'PAYLOAD_TOO_LARGE';
    case 429:
      return 'RATE_LIMITED';
    default:
      return 'INTERNAL_ERROR';
  }
}

function buildQueryString(
  params: Readonly<Record<string, string | number | boolean | undefined>>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) {
      search.set(key, String(value));
    }
  }
  const encoded = search.toString();
  return encoded.length > 0 ? `?${encoded}` : '';
}

export function formatApiError(error: unknown): string {
  if (error instanceof ParaboxApiError) {
    const retrySuffix =
      error.retryAfterSeconds !== undefined
        ? ` (retry in ${error.retryAfterSeconds}s)`
        : '';
    const reqSuffix = error.requestId ? ` [${error.requestId}]` : '';
    return `${error.code}: ${error.message}${retrySuffix}${reqSuffix}`;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

/**
 * Strictly typed HTTP client for Parabox Challenge `/api/v1` endpoints.
 * Validates every response against frozen Zod schemas from `@parabox/shared`.
 */
export class ParaboxApiClient {
  private readonly baseUrl: string;
  private readonly token: string | null;
  private readonly fetchImpl: typeof fetch;

  constructor(options?: ParaboxApiClientOptions) {
    this.baseUrl = normalizeBaseUrl(options?.baseUrl ?? getDefaultApiBaseUrl());
    const trimmedToken = options?.token?.trim() ?? '';
    this.token = trimmedToken.length > 0 ? trimmedToken : null;
    this.fetchImpl = options?.fetchImpl ?? ((input, init) => globalThis.fetch(input, init));
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  public hasToken(): boolean {
    return this.token !== null;
  }

  private async requestRaw(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
  ): Promise<{ readonly status: number; readonly rawBody: unknown }> {
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };

    if (this.token !== null) {
      headers.Authorization = `Bearer ${this.token}`;
    }

    let serializedBody: string | undefined;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      serializedBody = JSON.stringify(body);
    }

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers,
        ...(serializedBody !== undefined ? { body: serializedBody } : {}),
      });
    } catch (err) {
      throw new ParaboxApiError({
        status: 0,
        code: 'NETWORK_ERROR',
        message: `Network request failed (${method} ${path}): ${err instanceof Error ? err.message : String(err)}`,
      });
    }

    const retryAfterSeconds = parseRetryAfterSeconds(response.headers.get('retry-after'));

    let text = '';
    try {
      text = await response.text();
    } catch (err) {
      throw new ParaboxApiError({
        status: response.status,
        code: 'NETWORK_ERROR',
        message: `Failed reading response body: ${err instanceof Error ? err.message : String(err)}`,
      });
    }

    let parsedJson: unknown = undefined;
    if (text.trim().length > 0) {
      try {
        parsedJson = JSON.parse(text) as unknown;
      } catch {
        if (response.ok) {
          throw new ParaboxApiError({
            status: response.status,
            code: 'INVALID_RESPONSE',
            message: `Expected valid JSON response from ${method} ${path}`,
          });
        }
      }
    }

    if (!response.ok) {
      const apiErr = ApiErrorResponseSchema.safeParse(parsedJson);
      if (apiErr.success) {
        const { code, message, requestId, details } = apiErr.data.error;
        throw new ParaboxApiError({
          status: response.status,
          code,
          message,
          requestId,
          ...(details !== undefined ? { details } : {}),
          ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
        });
      }

      throw new ParaboxApiError({
        status: response.status,
        code: fallbackErrorCodeForStatus(response.status),
        message: `HTTP ${response.status} ${response.statusText || 'Request failed'}`,
        ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
      });
    }

    return { status: response.status, rawBody: parsedJson };
  }

  private async requestJson<TOutput>(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    schema: SafeParseSchema<TOutput>,
    body?: unknown,
  ): Promise<TOutput> {
    const { status, rawBody } = await this.requestRaw(method, path, body);
    const parsed = schema.safeParse(rawBody);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const issuePath = firstIssue?.path.length ? `${firstIssue.path.join('.')}: ` : '';
      throw new ParaboxApiError({
        status,
        code: 'INVALID_RESPONSE',
        message: `Response schema mismatch on ${method} ${path}: ${issuePath}${firstIssue?.message ?? 'invalid shape'}`,
      });
    }
    return parsed.data;
  }

  // Health
  public getHealth(): Promise<HealthResponse> {
    return this.requestJson('GET', '/health', HealthResponseSchema);
  }

  // Profiles
  public getMyProfile(): Promise<PublicProfile> {
    return this.requestJson('GET', '/profiles/me', PublicProfileSchema);
  }

  public updateMyProfile(input: UpdateProfileRequest): Promise<PublicProfile> {
    const validated = UpdateProfileRequestSchema.parse(input);
    return this.requestJson('PATCH', '/profiles/me', PublicProfileSchema, validated);
  }

  public getProfileByUsername(username: string): Promise<PublicProfile> {
    return this.requestJson(
      'GET',
      `/profiles/${encodeURIComponent(username)}`,
      PublicProfileSchema,
    );
  }

  // Levels CRUD & Publish
  public listLevels(params?: ListLevelsParams): Promise<LevelsPage> {
    const qs = buildQueryString({
      cursor: params?.cursor,
      limit: params?.limit,
      category: params?.category,
      visibility: params?.visibility,
      mine: params?.mine,
    });
    return this.requestJson('GET', `/levels${qs}`, LevelsPageSchema);
  }

  public getLevelDetail(levelId: string): Promise<LevelDetailResponse> {
    return this.requestJson(
      'GET',
      `/levels/${encodeURIComponent(levelId)}`,
      LevelDetailResponseSchema,
    );
  }

  public createLevel(input: CreateLevelRequest): Promise<LevelDetailResponse> {
    const validated = CreateLevelRequestSchema.parse(input);
    return this.requestJson('POST', '/levels', LevelDetailResponseSchema, validated);
  }

  public updateLevel(levelId: string, input: UpdateLevelRequest): Promise<LevelDetailResponse> {
    const validated = UpdateLevelRequestSchema.parse(input);
    return this.requestJson(
      'PATCH',
      `/levels/${encodeURIComponent(levelId)}`,
      LevelDetailResponseSchema,
      validated,
    );
  }

  public publishLevel(
    levelId: string,
    input: PublishLevelRequest = {},
  ): Promise<PublishLevelResponse> {
    const validated = PublishLevelRequestSchema.parse(input);
    return this.requestJson(
      'POST',
      `/levels/${encodeURIComponent(levelId)}/publish`,
      PublishLevelResponseSchema,
      validated,
    );
  }

  public archiveLevel(levelId: string): Promise<ArchiveLevelResponse> {
    return this.requestJson(
      'DELETE',
      `/levels/${encodeURIComponent(levelId)}`,
      ArchiveLevelResponseSchema,
    );
  }

  // Attempts, Solutions & Replays
  public startAttempt(
    levelId: string,
    input: StartAttemptRequest,
  ): Promise<StartAttemptResponse> {
    const validated = StartAttemptRequestSchema.parse(input);
    return this.requestJson(
      'POST',
      `/levels/${encodeURIComponent(levelId)}/attempts`,
      StartAttemptResponseSchema,
      validated,
    );
  }

  public submitSolution(
    levelId: string,
    input: SubmitSolutionRequest,
  ): Promise<SubmitSolutionResponse> {
    const validated = SubmitSolutionRequestSchema.parse(input);
    return this.requestJson(
      'POST',
      `/levels/${encodeURIComponent(levelId)}/solutions`,
      SubmitSolutionResponseSchema,
      validated,
    );
  }

  public getSolutionReplay(solutionId: string): Promise<ReplayResponse> {
    return this.requestJson(
      'GET',
      `/solutions/${encodeURIComponent(solutionId)}/replay`,
      ReplayResponseSchema,
    );
  }

  // Leaderboards
  public getLevelLeaderboard(
    levelId: string,
    params?: LeaderboardParams,
  ): Promise<LeaderboardPage> {
    const qs = buildQueryString({
      scope: params?.scope,
      cursor: params?.cursor,
      limit: params?.limit,
    });
    return this.requestJson(
      'GET',
      `/levels/${encodeURIComponent(levelId)}/leaderboard${qs}`,
      LeaderboardPageSchema,
    );
  }

  // Daily Challenge
  public getDailyChallenge(): Promise<DailyChallengeResponse> {
    return this.requestJson('GET', '/challenges/daily/today', DailyChallengeResponseSchema);
  }

  public getDailyLeaderboard(date: string, params?: LeaderboardParams): Promise<LeaderboardPage> {
    const qs = buildQueryString({
      scope: params?.scope,
      cursor: params?.cursor,
      limit: params?.limit,
    });
    return this.requestJson(
      'GET',
      `/challenges/daily/${encodeURIComponent(date)}/leaderboard${qs}`,
      LeaderboardPageSchema,
    );
  }

  // Friends
  public listFriends(params?: ListFriendsParams): Promise<FriendsPage> {
    const qs = buildQueryString({
      status: params?.status,
      cursor: params?.cursor,
      limit: params?.limit,
    });
    return this.requestJson('GET', `/friends${qs}`, FriendsPageSchema);
  }

  public sendFriendRequest(addresseeUsername: string): Promise<FriendEntry> {
    const validated = SendFriendRequestSchema.parse({ addresseeUsername });
    return this.requestJson('POST', '/friends/requests', FriendEntrySchema, validated);
  }

  public respondFriendRequest(
    friendshipId: string,
    action: RespondFriendRequest['action'],
  ): Promise<FriendEntry> {
    const validated = RespondFriendRequestSchema.parse({ action });
    return this.requestJson(
      'PATCH',
      `/friends/requests/${encodeURIComponent(friendshipId)}`,
      FriendEntrySchema,
      validated,
    );
  }

  public async removeFriend(friendshipId: string): Promise<void> {
    await this.requestRaw('DELETE', `/friends/${encodeURIComponent(friendshipId)}`);
  }

  // Private Challenges
  public createPrivateChallenge(
    input: CreatePrivateChallengeRequest,
  ): Promise<PrivateChallengeResponse> {
    const validated = CreatePrivateChallengeRequestSchema.parse(input);
    return this.requestJson(
      'POST',
      '/challenges/private',
      PrivateChallengeResponseSchema,
      validated,
    );
  }

  public getPrivateChallenge(code: string): Promise<PrivateChallengeDetailResponse> {
    return this.requestJson(
      'GET',
      `/challenges/private/${encodeURIComponent(code)}`,
      PrivateChallengeDetailResponseSchema,
    );
  }

  public async joinPrivateChallenge(code: string): Promise<PrivateChallengeDetailResponse> {
    const { status, rawBody } = await this.requestRaw(
      'POST',
      `/challenges/private/${encodeURIComponent(code)}/join`,
    );
    const detailParsed = PrivateChallengeDetailResponseSchema.safeParse(rawBody);
    if (detailParsed.success) {
      return detailParsed.data;
    }
    const summaryParsed = PrivateChallengeResponseSchema.safeParse(rawBody);
    if (summaryParsed.success) {
      return this.getPrivateChallenge(summaryParsed.data.inviteCode);
    }
    const firstIssue = detailParsed.error.issues[0];
    const issuePath = firstIssue?.path.length ? `${firstIssue.path.join('.')}: ` : '';
    throw new ParaboxApiError({
      status,
      code: 'INVALID_RESPONSE',
      message: `Response schema mismatch on POST /challenges/private/${code}/join: ${issuePath}${firstIssue?.message ?? 'invalid shape'}`,
    });
  }

  // Multiplayer Room Discovery
  public listMultiplayerRooms(params?: CursorParams): Promise<MultiplayerRoomsPage> {
    const qs = buildQueryString({
      cursor: params?.cursor,
      limit: params?.limit,
    });
    return this.requestJson('GET', `/multiplayer/rooms${qs}`, MultiplayerRoomsPageSchema);
  }
}
