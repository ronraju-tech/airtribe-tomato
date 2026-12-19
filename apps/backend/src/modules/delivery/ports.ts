/** The 3PL port (LLD 6.2). Each partner adapter maps its own status names onto DeliveryUpdate. */
export type DeliveryRequest = {
  pickup: { name: string; phone: string; address: string; lat: number; lng: number };
  drop: { name: string; phone: string; address: string; lat: number; lng: number };
  orderValuePaise: number;
  codAmountPaise: number;
  itemsSummary: string;
  readyAt: Date;
};

export const DELIVERY_STATUSES = ['assigned', 'arrived_pickup', 'picked_up', 'delivered', 'cancelled', 'failed'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export type DeliveryUpdate = {
  status: DeliveryStatus;
  rider?: { name: string; phoneMasked: string };
  location?: { lat: number; lng: number };
  etaPickupAt?: Date;
  etaDropAt?: Date;
  trackingUrl?: string;
  reason?: string;
  at: Date;
};

export type RawRequest = { headers: Record<string, string | string[] | undefined>; rawBody: Buffer };

export interface DeliveryProvider {
  readonly key: string;
  quote(i: DeliveryRequest): Promise<{ feePaise: number; pickupEtaMin: number } | null>;
  createJob(i: DeliveryRequest & { clientRef: string }): Promise<{ partnerJobId: string; feePaise?: number }>;
  cancelJob(partnerJobId: string, reason: string): Promise<void>;
  /** null while the partner is still looking for a rider (LLD has no status for that; this is the one divergence). */
  getStatus(partnerJobId: string): Promise<DeliveryUpdate | null>;
  verifyWebhook(req: RawRequest): boolean;
  parseWebhook(body: unknown): DeliveryUpdate & { partnerJobId: string; eventId: string };
}
