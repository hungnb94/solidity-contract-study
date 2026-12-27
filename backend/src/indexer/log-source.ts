export interface ChainEvent {
  transactionHash: string;
  logIndex: number;
  blockNumber: number;
  contract: string;
  name: string;
  // Addresses are checksummed and numbers are decimal strings.
  args: Record<string, string>;
}

export interface BlockRef {
  number: number;
  hash: string;
}

export interface BlockRange {
  from: number;
  to: number;
}

export interface LogSource {
  headBlock(): Promise<number>;
  blockHash(blockNumber: number): Promise<string | null>;
  read(range: BlockRange): Promise<{ events: ChainEvent[]; blocks: BlockRef[] }>;
}
