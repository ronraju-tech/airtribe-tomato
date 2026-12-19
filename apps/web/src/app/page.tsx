import { loadMenu } from '../lib/menu';
import { AddButton, CartPanel } from './store-client';
import { rupees } from '../lib/pricing';

const VEG_LABEL = { veg: 'Veg', non_veg: 'Non-veg', egg: 'Egg' } as const;

export default async function MenuPage() {
  const { menu, live } = await loadMenu();
  return (
    <div className="store">
      <section aria-label="Menu">
        {!live && <p className="muted">Sample menu: this outlet's menu is not connected yet.</p>}
        {menu.outletStatus !== 'open' && <p className="demo">The restaurant is {menu.outletStatus} right now.</p>}
        <nav className="cats">{menu.categories.map((c) => <a key={c.id ?? c.name} href={`#${c.id ?? 'other'}`}>{c.name}</a>)}</nav>
        {menu.categories.map((c) => (
          <div key={c.id ?? c.name} id={c.id ?? 'other'} className="cat">
            <h2>{c.name}</h2>
            <ul>
              {c.items.map((i) => (
                <li key={i.id} className="item">
                  <div>
                    <h3>{i.vegType && <span className={`veg ${i.vegType}`} role="img" aria-label={VEG_LABEL[i.vegType]} />}{i.name}</h3>
                    {i.description && <p>{i.description}</p>}
                    <strong>{rupees(i.pricePaise)}</strong>
                  </div>
                  {i.inStock && menu.outletStatus === 'open' ? <AddButton item={{ itemId: i.id, name: i.name, unitPricePaise: i.pricePaise }} /> : <span className="oos">Sold out</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </section>
      <CartPanel />
    </div>
  );
}
