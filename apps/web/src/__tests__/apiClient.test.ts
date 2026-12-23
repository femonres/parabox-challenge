import { describe, expect, it, vi } from 'vitest';
import { formatApiError, ParaboxApiClient, ParaboxApiError } from '../api/paraboxApiClient';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';
const ISO_NOW = '2026-12-23T20:00:00.000Z';

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...headers,
    },
  });
}

describe('ParaboxApiClient — typed Zod validation, auth headers, pagination, and error envelopes', () => {
  it('validates HealthResponse and omits Authorization header when unauthenticated', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        status: 'ok',
        service: 'parabox-api',
        version: '0.1.0',
        engineRulesVersion: '1.0.0',
      }),
    );

    const client = new ParaboxApiClient({
      baseUrl: 'http://127.0.0.1:3001/api/v1/',
      fetchImpl: mockFetch,
    });

    const health = await client.getHealth();
    expect(health.status).toBe('ok');
    expect(health.engineRulesVersion).toBe('1.0.0');

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe('http://127.0.0.1:3001/api/v1/health');
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
  });

  it('sends Authorization: Bearer header and builds cursor pagination query strings', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        items: [
          {
            id: UUID_1,
            authorId: UUID_2,
            authorUsername: 'alice_dev',
            title: 'Recursive Vault',
            visibility: 'public',
            category: 'competitive',
            solvabilityStatus: 'verified',
            competitiveEnabled: true,
            publishedVersionId: UUID_3,
            defaultTimeLimitMs: 120_000,
            createdAt: ISO_NOW,
            updatedAt: ISO_NOW,
          },
        ],
        nextCursor: 'cursor_page_2',
        hasMore: true,
      }),
    );

    const client = new ParaboxApiClient({
      baseUrl: 'http://127.0.0.1:3001/api/v1',
      token: 'eyJ.mock.jwt',
      fetchImpl: mockFetch,
    });

    const page = await client.listLevels({
      cursor: 'cursor_page_1',
      limit: 10,
      category: 'competitive',
      mine: true,
    });

    expect(page.items).toHaveLength(1);
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toBe('cursor_page_2');

    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe(
      'http://127.0.0.1:3001/api/v1/levels?cursor=cursor_page_1&limit=10&category=competitive&mine=true',
    );
    const headers = init?.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer eyJ.mock.jwt');
  });

  it('parses ApiErrorResponse envelope and Retry-After header on 429 RATE_LIMITED', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockImplementation(async () =>
      jsonResponse(
        {
          error: {
            code: 'RATE_LIMITED',
            message: 'Too many solution submissions',
            details: { limit: 10 },
            requestId: 'req_429_test',
          },
        },
        429,
        { 'Retry-After': '45' },
      ),
    );

    const client = new ParaboxApiClient({
      baseUrl: 'http://127.0.0.1:3001/api/v1',
      token: 'jwt-token',
      fetchImpl: mockFetch,
    });

    await expect(client.getMyProfile()).rejects.toMatchObject({
      name: 'ParaboxApiError',
      status: 429,
      code: 'RATE_LIMITED',
      requestId: 'req_429_test',
      retryAfterSeconds: 45,
    });

    try {
      await client.getMyProfile();
    } catch (err) {
      expect(err).toBeInstanceOf(ParaboxApiError);
      expect(formatApiError(err)).toContain('RATE_LIMITED');
      expect(formatApiError(err)).toContain('retry in 45s');
      expect(formatApiError(err)).toContain('req_429_test');
    }
  });

  it('throws INVALID_RESPONSE when server payload fails Zod schema validation', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        status: 'degraded',
        service: 'parabox-api',
      }),
    );

    const client = new ParaboxApiClient({
      baseUrl: 'http://127.0.0.1:3001/api/v1',
      fetchImpl: mockFetch,
    });

    await expect(client.getHealth()).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
      status: 200,
    });
  });

  it('wraps network failures as NETWORK_ERROR without leaking unhandled rejections', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
    const client = new ParaboxApiClient({
      baseUrl: 'http://127.0.0.1:3001/api/v1',
      fetchImpl: mockFetch,
    });

    await expect(client.getHealth()).rejects.toMatchObject({
      code: 'NETWORK_ERROR',
      status: 0,
    });
  });

  it('supports 204 No Content on DELETE /friends/:id', async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    const client = new ParaboxApiClient({
      baseUrl: 'http://127.0.0.1:3001/api/v1',
      token: 'jwt-token',
      fetchImpl: mockFetch,
    });

    await expect(client.removeFriend(UUID_1)).resolves.toBeUndefined();
  });
});
