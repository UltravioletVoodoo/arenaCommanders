declare const process: {
  cwd(): string;
};

declare module 'node:fs' {
  export function readFileSync(path: URL | string): Uint8Array;
  export function existsSync(path: string): boolean;
}
