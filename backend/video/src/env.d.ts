// webpack's require.context, used by Root.tsx to load every episode's plan and timing.
interface WebpackContext {
  keys(): string[];
  (key: string): unknown;
}
declare const require: { context(directory: string, deep: boolean, filter: RegExp): WebpackContext };
