import { storeGet } from './brand';

/** The Menu contract of GET /v1/store/outlets/{id}/menu (LLD 5.7), minus modifier groups, which this site ignores for now. */
export type MenuItem = { id: string; name: string; description: string | null; pricePaise: number; vegType: 'veg' | 'non_veg' | 'egg' | null; inStock: boolean };
export type Menu = { outletId: string; outletStatus: 'open' | 'paused' | 'closed'; categories: { id: string | null; name: string; items: MenuItem[] }[] };

const item = (id: string, name: string, pricePaise: number, vegType: MenuItem['vegType'], description: string | null, inStock = true): MenuItem => ({ id, name, description, pricePaise, vegType, inStock });

// shortcut: hardcoded menu, replace with GET /v1/store/outlets/{id}/menu once the catalogue API ships (T16).
export const DEMO_MENU: Menu = {
  outletId: 'demo-outlet',
  outletStatus: 'open',
  categories: [
    { id: 'starters', name: 'Starters', items: [
      item('paneer-tikka', 'Paneer Tikka', 24900, 'veg', 'Charred cottage cheese, mint chutney'),
      item('chicken-65', 'Chicken 65', 27900, 'non_veg', 'Crisp, curry-leaf tempered chicken'),
      item('samosa', 'Samosa (2 pcs)', 8900, 'veg', 'Potato and pea, tamarind chutney'),
    ] },
    { id: 'mains', name: 'Mains', items: [
      item('butter-chicken', 'Butter Chicken', 34900, 'non_veg', 'Tomato, butter and fenugreek gravy'),
      item('dal-makhani', 'Dal Makhani', 25900, 'veg', 'Black lentils slow cooked overnight'),
      item('egg-curry', 'Egg Curry', 21900, 'egg', 'Boiled eggs in onion-tomato masala'),
      item('biryani', 'Hyderabadi Veg Biryani', 29900, 'veg', 'Dum cooked basmati, raita', false),
    ] },
    { id: 'breads', name: 'Breads and rice', items: [
      item('butter-naan', 'Butter Naan', 6900, 'veg', null),
      item('jeera-rice', 'Jeera Rice', 14900, 'veg', 'Basmati with cumin'),
    ] },
    { id: 'desserts', name: 'Desserts', items: [
      item('gulab-jamun', 'Gulab Jamun (2 pcs)', 9900, 'veg', 'Warm, cardamom syrup'),
    ] },
  ],
};

/**
 * The outlet's live menu when STORE_OUTLET_ID is set and the API answers, else the demo menu.
 * shortcut: one outlet per deploy, pick it with POST /v1/store/serviceability from the customer's location when brands run several.
 */
export async function loadMenu(): Promise<{ menu: Menu; live: boolean }> {
  const outletId = process.env.STORE_OUTLET_ID;
  const menu = outletId ? await storeGet<Menu>(`/outlets/${encodeURIComponent(outletId)}/menu`) : null;
  return menu ? { menu, live: true } : { menu: DEMO_MENU, live: false };
}
