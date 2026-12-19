/** Push and voice-call ports (LLD 6.3). FCM per brand and an IVR vendor replace the fakes once accounts exist. */
export interface PushProvider {
  send(i: { brandId: string; tokens: string[]; title: string; body: string; data: Record<string, string> }): Promise<{ invalidTokens: string[] }>;
}
export interface CallProvider {
  call(i: { to: string; message: string }): Promise<void>;
}

export class FakePush implements PushProvider {
  readonly sent: Array<{ brandId: string; tokens: string[]; title: string; body: string; data: Record<string, string> }> = [];
  /** Tokens to report as invalid, the way FCM reports uninstalled apps. */
  readonly invalid = new Set<string>();
  async send(i: Parameters<PushProvider['send']>[0]) {
    this.sent.push(i);
    if (this.sent.length > 1000) this.sent.shift();
    return { invalidTokens: i.tokens.filter((t) => this.invalid.has(t)) };
  }
}

export class FakeCalls implements CallProvider {
  readonly made: Array<{ to: string; message: string }> = [];
  async call(i: { to: string; message: string }) {
    this.made.push(i);
    if (this.made.length > 1000) this.made.shift();
  }
}
