const DEFAULT_CHUNK = BigInt(process.env.NEXT_PUBLIC_LOG_CHUNK_SIZE || "950");
const PARALLEL = 4;

/**
 * Fetch logs across a block range in RPC-safe chunks (<= 950 blocks for Ink Sepolia's 1,000-block cap),
 * halving the chunk size automatically if an RPC still rejects the range.
 */
export async function fetchLogsChunked<T>(
  fetchRange: (fromBlock: bigint, toBlock: bigint) => Promise<T[]>,
  fromBlock: bigint,
  toBlock: bigint,
  chunk: bigint = DEFAULT_CHUNK,
): Promise<T[]> {
  if (toBlock < fromBlock) return [];
  const safeChunk = chunk > 950n ? 950n : chunk;

  const ranges: [bigint, bigint][] = [];
  for (let start = fromBlock; start <= toBlock; start += safeChunk) {
    const end = start + safeChunk - 1n > toBlock ? toBlock : start + safeChunk - 1n;
    ranges.push([start, end]);
  }

  const fetchOne = async ([from, to]: [bigint, bigint]): Promise<T[]> => {
    try {
      return await fetchRange(from, to);
    } catch (err) {
      if (to - from < 50n) throw err;
      const mid = from + (to - from) / 2n;
      const [a, b] = await Promise.all([fetchOne([from, mid]), fetchOne([mid + 1n, to])]);
      return [...a, ...b];
    }
  };

  const results: T[][] = new Array(ranges.length);
  for (let i = 0; i < ranges.length; i += PARALLEL) {
    const batch = ranges.slice(i, i + PARALLEL);
    const out = await Promise.all(batch.map(fetchOne));
    out.forEach((r, j) => (results[i + j] = r));
  }
  return results.flat();
}
