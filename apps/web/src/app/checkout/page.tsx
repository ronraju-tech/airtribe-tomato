import { loadBrand } from '../../lib/brand';
import { CheckoutForm } from './checkout-form';

export default async function CheckoutPage() {
  const { brand } = await loadBrand();
  const prefix = brand.slug.split('-').map((w) => w[0]).join('').toUpperCase().slice(0, 4) || 'OD';
  return <CheckoutForm codEnabled={brand.codEnabled} prefix={prefix} />;
}
