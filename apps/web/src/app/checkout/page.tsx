import { loadBrand } from '../../lib/brand';
import { loadMenu } from '../../lib/menu';
import { CheckoutForm } from './checkout-form';

export default async function CheckoutPage() {
  const [{ brand }, { menu, live }] = await Promise.all([loadBrand(), loadMenu()]);
  if (!live) return <p className="panel">Ordering opens once this store&apos;s menu is connected.</p>;
  return <CheckoutForm brandName={brand.name} codEnabled={brand.codEnabled} takeawayOutletId={menu.outletId} />;
}
