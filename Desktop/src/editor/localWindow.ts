export type LocalChannel = {
  send: (data: string) => void;
  close: (suspend?: string) => void;
  onmessage: ((event: MessageEvent) => void) | null;
  onclose: ((code?: number) => void) | null;
};
