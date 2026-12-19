/**
 * Demo restaurant data for local development and staging (seeded by demo-seed.ts).
 * Brand names are made up. Prices are in paise; hours are IST, weekday 0 = Sunday.
 */


type Veg = 'veg' | 'non_veg' | 'egg';
export type DemoItem = { name: string; description: string; price: number; veg: Veg; tags?: string[]; mods?: string[]; packaging?: number };
export type DemoBrand = {
  slug: string;
  name: string;
  prefix: string;
  primaryColor: string;
  plan: 'starter' | 'growth' | 'chain';
  /** Modifier groups by key; items list the keys they use. */
  groups: Record<string, { name: string; min: number; max: number; options: Array<[name: string, pricePaise: number]> }>;
  menu: Array<{ category: string; items: DemoItem[] }>;
  outlets: Array<{
    key: string;
    name: string;
    address: string;
    phone: string;
    at: { lat: number; lng: number };
    gstin: string;
    fssaiNo: string;
    /** [opens, closes] for every day; closes before opens means past midnight. */
    hours: [string, string];
    /** Delivery radius in km and the fee rule for that zone. */
    zoneKm: number;
    minOrderPaise: number;
    /** Item names priced differently at this outlet. */
    priceOverrides?: Record<string, number>;
  }>;
};

const SPICE: DemoBrand['groups'][string] = { name: 'Spice level', min: 1, max: 1, options: [['Mild', 0], ['Medium', 0], ['Hot', 0]] };

export const DEMO_BRANDS: DemoBrand[] = [
  {
    slug: 'spice-route',
    name: 'Spice Route Kitchen',
    prefix: 'SRK',
    primaryColor: '#b45309',
    plan: 'growth',
    groups: {
      spice: SPICE,
      bread: { name: 'Add bread', min: 0, max: 3, options: [['Butter naan', 6000], ['Garlic naan', 7000], ['Tandoori roti', 3500], ['Laccha paratha', 6500]] },
      portion: { name: 'Portion', min: 1, max: 1, options: [['Half', 0], ['Full', 14000]] },
      rice: { name: 'Rice', min: 1, max: 1, options: [['Steamed rice', 0], ['Jeera rice', 4000]] },
    },
    menu: [
      {
        category: 'Starters',
        items: [
          { name: 'Paneer Tikka', description: 'Cottage cheese marinated in hung curd and spices, char-grilled in the tandoor.', price: 29900, veg: 'veg', tags: ['bestseller'], mods: ['spice'] },
          { name: 'Hara Bhara Kebab', description: 'Spinach, peas and potato patties with mint chutney.', price: 24900, veg: 'veg' },
          { name: 'Chicken Tikka', description: 'Boneless chicken thigh in a smoky red marinade.', price: 34900, veg: 'non_veg', tags: ['bestseller'], mods: ['spice'] },
          { name: 'Amritsari Fish', description: 'Basa fillets in a spiced gram flour batter, fried crisp.', price: 37900, veg: 'non_veg' },
        ],
      },
      {
        category: 'Curries',
        items: [
          { name: 'Butter Chicken', description: 'Tandoori chicken in a velvety tomato, butter and fenugreek gravy.', price: 26900, veg: 'non_veg', tags: ['bestseller'], mods: ['portion', 'bread'] },
          { name: 'Paneer Butter Masala', description: 'Soft paneer cubes in a rich tomato and cashew gravy.', price: 23900, veg: 'veg', mods: ['portion', 'bread'] },
          { name: 'Dal Makhani', description: 'Black lentils slow-cooked overnight with butter and cream.', price: 21900, veg: 'veg', tags: ['bestseller'], mods: ['portion', 'bread'] },
          { name: 'Mutton Rogan Josh', description: 'Kashmiri-style mutton curry with whole spices.', price: 34900, veg: 'non_veg', mods: ['portion', 'spice', 'bread'] },
          { name: 'Egg Curry', description: 'Boiled eggs in an onion-tomato masala.', price: 19900, veg: 'egg', mods: ['spice'] },
        ],
      },
      {
        category: 'Biryani & Rice',
        items: [
          { name: 'Chicken Dum Biryani', description: 'Basmati rice and chicken sealed and slow-cooked, served with raita.', price: 32900, veg: 'non_veg', tags: ['bestseller'], mods: ['spice'], packaging: 1500 },
          { name: 'Veg Dum Biryani', description: 'Seasonal vegetables and basmati, dum-cooked with saffron.', price: 26900, veg: 'veg', mods: ['spice'], packaging: 1500 },
          { name: 'Rajma Chawal Bowl', description: 'Red kidney bean curry over rice.', price: 18900, veg: 'veg', mods: ['rice'] },
        ],
      },
      {
        category: 'Breads',
        items: [
          { name: 'Butter Naan', description: 'Leavened bread from the tandoor, brushed with butter.', price: 6000, veg: 'veg' },
          { name: 'Garlic Naan', description: 'Naan topped with garlic and coriander.', price: 7000, veg: 'veg' },
          { name: 'Tandoori Roti', description: 'Whole wheat bread from the tandoor.', price: 3500, veg: 'veg' },
        ],
      },
      {
        category: 'Desserts & Drinks',
        items: [
          { name: 'Gulab Jamun (2 pcs)', description: 'Warm milk dumplings in cardamom syrup.', price: 9900, veg: 'veg' },
          { name: 'Rasmalai (2 pcs)', description: 'Cottage cheese discs in saffron milk.', price: 12900, veg: 'veg' },
          { name: 'Sweet Lassi', description: 'Thick churned yoghurt drink.', price: 9900, veg: 'veg' },
          { name: 'Masala Chaas', description: 'Spiced buttermilk with roasted cumin.', price: 6900, veg: 'veg' },
        ],
      },
    ],
    outlets: [
      { key: 'indiranagar', name: 'Spice Route Kitchen, Indiranagar', address: '42, 100 Feet Road, HAL 2nd Stage, Indiranagar, Bengaluru 560038', phone: '+918041000101', at: { lat: 12.9719, lng: 77.6412 }, gstin: '29AAKCS1234A1Z5', fssaiNo: '11223344556601', hours: ['11:30', '23:30'], zoneKm: 5, minOrderPaise: 19900 },
      { key: 'koramangala', name: 'Spice Route Kitchen, Koramangala', address: '15, 80 Feet Road, 4th Block, Koramangala, Bengaluru 560034', phone: '+918041000102', at: { lat: 12.9352, lng: 77.6245 }, gstin: '29AAKCS1234A1Z5', fssaiNo: '11223344556602', hours: ['12:00', '01:00'], zoneKm: 5, minOrderPaise: 19900 },
      { key: 'bandra', name: 'Spice Route Kitchen, Bandra West', address: 'Shop 3, Hill Road, Bandra West, Mumbai 400050', phone: '+912226000103', at: { lat: 19.0544, lng: 72.8296 }, gstin: '27AAKCS1234A1Z9', fssaiNo: '11223344556603', hours: ['11:30', '23:30'], zoneKm: 4, minOrderPaise: 24900, priceOverrides: { 'Butter Chicken': 28900, 'Chicken Dum Biryani': 34900 } },
    ],
  },
  {
    slug: 'bun-patty',
    name: 'Bun & Patty Co.',
    prefix: 'BPC',
    primaryColor: '#dc2626',
    plan: 'starter',
    groups: {
      cheese: { name: 'Extra cheese', min: 0, max: 1, options: [['Cheddar slice', 3000], ['Jalapeño cheese sauce', 4000]] },
      meal: { name: 'Make it a meal', min: 0, max: 1, options: [['Fries + Coke', 9900], ['Peri peri fries + Lemon iced tea', 11900]] },
      dip: { name: 'Dip', min: 0, max: 2, options: [['Chipotle mayo', 2500], ['Garlic aioli', 2500], ['Cheese sauce', 3000]] },
      size: { name: 'Size', min: 1, max: 1, options: [['Regular', 0], ['Large', 6000]] },
    },
    menu: [
      {
        category: 'Burgers',
        items: [
          { name: 'Classic Chicken Burger', description: 'Crispy fried chicken thigh, lettuce, pickles and house mayo.', price: 22900, veg: 'non_veg', tags: ['bestseller'], mods: ['cheese', 'meal'] },
          { name: 'Smash Lamb Burger', description: 'Two smashed lamb patties, caramelised onions, cheddar.', price: 32900, veg: 'non_veg', mods: ['cheese', 'meal'] },
          { name: 'Aloo Tikki Burger', description: 'Spiced potato patty, tomato, onion and tamarind mayo.', price: 14900, veg: 'veg', mods: ['cheese', 'meal'] },
          { name: 'Paneer Makhani Burger', description: 'Grilled paneer slab with makhani sauce and slaw.', price: 21900, veg: 'veg', tags: ['new'], mods: ['cheese', 'meal'] },
          { name: 'Egg & Cheese Burger', description: 'Fried egg, cheddar and sriracha mayo on a brioche bun.', price: 17900, veg: 'egg', mods: ['meal'] },
        ],
      },
      {
        category: 'Wraps',
        items: [
          { name: 'Peri Peri Chicken Wrap', description: 'Grilled peri peri chicken, onions and garlic sauce in a tortilla.', price: 19900, veg: 'non_veg', mods: ['dip'] },
          { name: 'Falafel Wrap', description: 'Falafel, hummus, pickled cucumber and tahini.', price: 17900, veg: 'veg', mods: ['dip'] },
        ],
      },
      {
        category: 'Sides',
        items: [
          { name: 'Salted Fries', description: 'Skin-on fries with sea salt.', price: 9900, veg: 'veg', mods: ['size', 'dip'] },
          { name: 'Peri Peri Fries', description: 'Fries tossed in peri peri spice.', price: 11900, veg: 'veg', tags: ['bestseller'], mods: ['size', 'dip'] },
          { name: 'Chicken Wings (6 pcs)', description: 'Buffalo wings with blue cheese dip.', price: 24900, veg: 'non_veg', mods: ['dip'] },
          { name: 'Onion Rings', description: 'Beer-battered onion rings.', price: 12900, veg: 'veg', mods: ['dip'] },
        ],
      },
      {
        category: 'Shakes & Drinks',
        items: [
          { name: 'Oreo Shake', description: 'Vanilla ice cream blended with Oreo cookies.', price: 16900, veg: 'veg', mods: ['size'] },
          { name: 'Cold Coffee', description: 'Strong coffee, milk and ice cream.', price: 13900, veg: 'veg', mods: ['size'] },
          { name: 'Lemon Iced Tea', description: 'Brewed black tea with lemon.', price: 8900, veg: 'veg' },
        ],
      },
    ],
    outlets: [
      { key: 'andheri', name: 'Bun & Patty Co., Andheri West', address: '7, Lokhandwala Complex Back Road, Andheri West, Mumbai 400053', phone: '+912226000201', at: { lat: 19.1364, lng: 72.8296 }, gstin: '27AAHCB5678B1Z2', fssaiNo: '11223344556611', hours: ['12:00', '02:00'], zoneKm: 5, minOrderPaise: 14900 },
      { key: 'koregaon-park', name: 'Bun & Patty Co., Koregaon Park', address: 'Lane 6, North Main Road, Koregaon Park, Pune 411001', phone: '+912066000202', at: { lat: 18.5362, lng: 73.8940 }, gstin: '27AAHCB5678B1Z2', fssaiNo: '11223344556612', hours: ['11:00', '23:00'], zoneKm: 6, minOrderPaise: 14900 },
    ],
  },
  {
    slug: 'dosa-daily',
    name: 'Dosa Daily',
    prefix: 'DD',
    primaryColor: '#15803d',
    plan: 'starter',
    groups: {
      chutney: { name: 'Extra chutney', min: 0, max: 2, options: [['Coconut chutney', 1500], ['Tomato chutney', 1500], ['Podi with ghee', 2500]] },
      ghee: { name: 'Make it ghee roast', min: 0, max: 1, options: [['Ghee roast', 3000]] },
    },
    menu: [
      {
        category: 'Dosas',
        items: [
          { name: 'Masala Dosa', description: 'Crisp rice and lentil crepe with spiced potato, sambar and chutney.', price: 12900, veg: 'veg', tags: ['bestseller'], mods: ['ghee', 'chutney'] },
          { name: 'Mysore Masala Dosa', description: 'Dosa spread with fiery red chutney and filled with potato masala.', price: 14900, veg: 'veg', mods: ['ghee', 'chutney'] },
          { name: 'Rava Onion Dosa', description: 'Lacy semolina dosa with onions and green chillies.', price: 14900, veg: 'veg', mods: ['chutney'] },
          { name: 'Paper Plain Dosa', description: 'Extra thin, extra crisp, served with sambar.', price: 11900, veg: 'veg', mods: ['ghee', 'chutney'] },
          { name: 'Egg Dosa', description: 'Dosa topped with beaten egg, onions and pepper.', price: 13900, veg: 'egg', mods: ['chutney'] },
        ],
      },
      {
        category: 'Idli & Vada',
        items: [
          { name: 'Idli (2 pcs)', description: 'Steamed rice cakes with sambar and chutney.', price: 6900, veg: 'veg', mods: ['chutney'] },
          { name: 'Medu Vada (2 pcs)', description: 'Crisp lentil doughnuts with sambar.', price: 7900, veg: 'veg', mods: ['chutney'] },
          { name: 'Ghee Podi Idli', description: 'Mini idlis tossed in ghee and gunpowder.', price: 10900, veg: 'veg', tags: ['bestseller'] },
        ],
      },
      {
        category: 'Meals',
        items: [
          { name: 'South Indian Thali', description: 'Rice, sambar, rasam, two poriyals, curd, papad and payasam.', price: 22900, veg: 'veg', packaging: 2000 },
          { name: 'Curd Rice', description: 'Tempered curd rice with pomegranate.', price: 10900, veg: 'veg' },
        ],
      },
      {
        category: 'Beverages',
        items: [
          { name: 'Filter Coffee', description: 'Chicory-blend decoction with frothy milk.', price: 5900, veg: 'veg', tags: ['bestseller'] },
          { name: 'Masala Chai', description: 'Tea brewed with ginger and cardamom.', price: 4900, veg: 'veg' },
        ],
      },
    ],
    outlets: [
      { key: 'jayanagar', name: 'Dosa Daily, Jayanagar', address: '210, 11th Main Road, 4th Block, Jayanagar, Bengaluru 560011', phone: '+918041000301', at: { lat: 12.9250, lng: 77.5838 }, gstin: '29AAFCD9012C1Z7', fssaiNo: '11223344556621', hours: ['07:00', '22:30'], zoneKm: 4, minOrderPaise: 9900 },
      { key: 'baner', name: 'Dosa Daily, Baner', address: 'Shop 12, Baner Road, near Balewadi Phata, Pune 411045', phone: '+912066000302', at: { lat: 18.5590, lng: 73.7868 }, gstin: '27AAFCD9012C1Z1', fssaiNo: '11223344556622', hours: ['07:00', '22:30'], zoneKm: 5, minOrderPaise: 9900 },
    ],
  },
];
