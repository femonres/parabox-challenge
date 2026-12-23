import { promisify } from 'node:util';
import {
  createGunzip,
  createZstdDecompress,
  gzip,
  zstdCompress,
} from 'node:zlib';
import type * as z from 'zod';
import {
  API_PAYLOAD_LIMITS,
  type ReplayCompressionCodec,
  type ReplayPayload,
} from '@parabox/shared';
import {
  formatZodIssues,
  payloadTooLarge,
  validationError,
} from './errors.js';

const gzipAsync = promisify(gzip);
const zstdCompressAsync = promisify(zstdCompress);

export interface CompressedReplay {
  readonly bytes: Buffer;
  readonly codec: ReplayCompressionCodec;
  readonly uncompressedBytes: number;
  readonly compressedBytes: number;
}

export interface DecompressLimits {
  readonly maxCompressedBytes?: number;
  readonly maxUncompressedBytes?: number;
}

export interface ReadBoundedJsonOptions {
  readonly maxBytes: number;
  readonly allowCompression?: boolean;
  readonly maxCompressedBytes?: number;
}

export async function compressReplayPayload(
  payload: ReplayPayload,
  codec: ReplayCompressionCodec = 'gzip',
): Promise<CompressedReplay> {
  const json = JSON.stringify(payload);
  const input = Buffer.from(json, 'utf8');
  const uncompressedBytes = input.byteLength;

  if (uncompressedBytes === 0) {
    throw validationError('Replay payload cannot be empty');
  }
  if (uncompressedBytes > API_PAYLOAD_LIMITS.replayUncompressedBytes) {
    throw payloadTooLarge(
      `Replay payload exceeds uncompressed limit of ${API_PAYLOAD_LIMITS.replayUncompressedBytes} bytes`,
      {
        uncompressedBytes,
        maxUncompressedBytes: API_PAYLOAD_LIMITS.replayUncompressedBytes,
      },
    );
  }

  const compressed =
    codec === 'zstd'
      ? await zstdCompressAsync(input)
      : await gzipAsync(input, { level: 6 });

  const compressedBytes = compressed.byteLength;
  if (compressedBytes === 0 || compressedBytes > API_PAYLOAD_LIMITS.replayCompressedBytes) {
    throw payloadTooLarge(
      `Compressed replay exceeds limit of ${API_PAYLOAD_LIMITS.replayCompressedBytes} bytes`,
      {
        compressedBytes,
        maxCompressedBytes: API_PAYLOAD_LIMITS.replayCompressedBytes,
        codec,
      },
    );
  }

  return {
    bytes: compressed,
    codec,
    uncompressedBytes,
    compressedBytes,
  };
}

/**
 * Streaming bounded decompression protecting against zip bombs (AR-03 / DB-01).
 * Immediately aborts and destroys the zlib stream if output exceeds `maxUncompressedBytes`.
 */
export async function decompressReplayPayload(
  compressed: Uint8Array,
  codec: ReplayCompressionCodec,
  limits?: DecompressLimits,
): Promise<Buffer> {
  const maxCompressedBytes =
    limits?.maxCompressedBytes ?? API_PAYLOAD_LIMITS.replayCompressedBytes;
  const maxUncompressedBytes =
    limits?.maxUncompressedBytes ?? API_PAYLOAD_LIMITS.replayUncompressedBytes;

  if (compressed.byteLength === 0) {
    throw validationError('Compressed payload cannot be empty', { encoding: codec });
  }
  if (compressed.byteLength > maxCompressedBytes) {
    throw payloadTooLarge(
      `Compressed payload exceeds limit of ${maxCompressedBytes} bytes`,
      { compressedBytes: compressed.byteLength, maxCompressedBytes, encoding: codec },
    );
  }

  return new Promise<Buffer>((resolve, reject) => {
    const stream =
      codec === 'zstd'
        ? createZstdDecompress({ chunkSize: 16 * 1024 })
        : createGunzip({ chunkSize: 16 * 1024 });

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const fail = (err: Error): void => {
      if (settled) return;
      settled = true;
      stream.removeAllListeners();
      stream.on('error', () => {});
      stream.destroy();
      reject(err);
    };

    stream.on('data', (chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.byteLength;
      if (totalBytes > maxUncompressedBytes) {
        fail(
          payloadTooLarge(
            `Decompressed payload exceeds limit of ${maxUncompressedBytes} bytes`,
            { maxUncompressedBytes, encoding: codec },
          ),
        );
        return;
      }
      chunks.push(chunk);
    });

    stream.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, totalBytes));
    });

    stream.on('error', () => {
      fail(
        validationError('Malformed compressed request or stored replay payload', {
          encoding: codec,
        }),
      );
    });

    stream.end(compressed);
  });
}

export async function readBoundedRawBody(
  request: Request,
  maxBytes: number,
): Promise<Uint8Array> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null && contentLengthHeader.trim() !== '') {
    const parsedLength = Number(contentLengthHeader);
    if (!Number.isInteger(parsedLength) || parsedLength < 0) {
      throw validationError('Invalid Content-Length header');
    }
    if (parsedLength > maxBytes) {
      throw payloadTooLarge(`Request body exceeds limit of ${maxBytes} bytes`, {
        contentLength: parsedLength,
        maxBytes,
      });
    }
  }

  if (request.body === null) {
    return new Uint8Array(0);
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw payloadTooLarge(`Request body exceeds limit of ${maxBytes} bytes`, {
          maxBytes,
        });
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const out = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function readBoundedJsonBody<T extends z.ZodType>(
  request: Request,
  schema: T,
  options: ReadBoundedJsonOptions,
): Promise<z.infer<T>> {
  const encodingRaw = request.headers.get('content-encoding')?.trim().toLowerCase() ?? '';
  let jsonBytes: Uint8Array;

  if (encodingRaw === '' || encodingRaw === 'identity') {
    jsonBytes = await readBoundedRawBody(request, options.maxBytes);
  } else if (encodingRaw === 'gzip' || encodingRaw === 'zstd') {
    if (!options.allowCompression) {
      throw validationError('Compressed request body is not supported on this endpoint', {
        contentEncoding: encodingRaw,
      });
    }
    const maxCompressedBytes =
      options.maxCompressedBytes ?? API_PAYLOAD_LIMITS.replayCompressedBytes;
    const rawCompressed = await readBoundedRawBody(request, maxCompressedBytes);
    jsonBytes = await decompressReplayPayload(rawCompressed, encodingRaw, {
      maxCompressedBytes,
      maxUncompressedBytes: options.maxBytes,
    });
  } else {
    throw validationError('Unsupported Content-Encoding header', {
      contentEncoding: encodingRaw,
    });
  }

  if (jsonBytes.byteLength === 0) {
    throw validationError('Request body must be valid JSON');
  }

  let parsedJson: unknown;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(jsonBytes);
    parsedJson = JSON.parse(text);
  } catch {
    throw validationError('Request body must be valid UTF-8 JSON');
  }

  const validated = schema.safeParse(parsedJson);
  if (!validated.success) {
    throw validationError('Request body validation failed', formatZodIssues(validated.error));
  }
  return validated.data;
}
