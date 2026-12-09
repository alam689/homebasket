import type { Brand, Category, Product } from '../types'

export const categories: Category[] = [
  { id: 'c-women', slug: 'womens-fashion', name: { en: "Women's Fashion", bn: 'নারীদের পোশাক' }, icon: '🥻' },
  { id: 'c-men', slug: 'mens-fashion', name: { en: "Men's Fashion", bn: 'পুরুষদের পোশাক' }, icon: '👔' },
  { id: 'c-shoes', slug: 'footwear-bags', name: { en: 'Footwear & Bags', bn: 'জুতা ও ব্যাগ' }, icon: '👟' },
  { id: 'c-care', slug: 'beauty-personal-care', name: { en: 'Beauty & Personal Care', bn: 'সৌন্দর্য ও ব্যক্তিগত যত্ন' }, icon: '💄' },
  { id: 'c-living', slug: 'home-living', name: { en: 'Home & Living', bn: 'ঘর ও সাজসজ্জা' }, icon: '🛋️' },
  { id: 'c-elec', slug: 'electronics-gadgets', name: { en: 'Electronics & Gadgets', bn: 'ইলেকট্রনিক্স ও গ্যাজেট' }, icon: '🎧' },
  { id: 'c-kids', slug: 'kids-baby', name: { en: 'Kids & Baby', bn: 'শিশু ও বেবি' }, icon: '🧸' },
  { id: 'c-sports', slug: 'sports-fitness', name: { en: 'Sports & Fitness', bn: 'খেলাধুলা ও ফিটনেস' }, icon: '⚽' },
  { id: 'c-books', slug: 'books-stationery', name: { en: 'Books & Stationery', bn: 'বই ও স্টেশনারি' }, icon: '📚' },
  { id: 'c-grocery', slug: 'groceries', name: { en: 'Groceries', bn: 'মুদি পণ্য' }, icon: '🛒' },
  { id: 'c-fresh', slug: 'fresh-food', name: { en: 'Fresh Food', bn: 'তাজা খাবার' }, icon: '🥬' },
  { id: 'c-home', slug: 'household', name: { en: 'Household & Cleaning', bn: 'গৃহস্থালি ও পরিষ্কার' }, icon: '🧼' },
]

export const brands: Brand[] = [
  { id: 'b-hb', name: { en: 'HomeBasket Fresh', bn: 'হোমবাস্কেট ফ্রেশ' } },
  { id: 'b-chashi', name: { en: 'Chashi', bn: 'চাষী' } },
  { id: 'b-teer', name: { en: 'Teer', bn: 'তীর' } },
  { id: 'b-radhuni', name: { en: 'Radhuni', bn: 'রাঁধুনী' } },
  { id: 'b-pran', name: { en: 'Pran', bn: 'প্রাণ' } },
  { id: 'b-aarong', name: { en: 'Aarong Dairy', bn: 'আড়ং ডেইরি' } },
  { id: 'b-ispahani', name: { en: 'Ispahani', bn: 'ইস্পাহানি' } },
  { id: 'b-lux', name: { en: 'Lux', bn: 'লাক্স' } },
  { id: 'b-vim', name: { en: 'Vim', bn: 'ভিম' } },
  { id: 'b-tanti', name: { en: 'Deshi Tanti', bn: 'দেশি তাঁতি' } },
  { id: 'b-thread', name: { en: 'Urban Thread', bn: 'আরবান থ্রেড' } },
  { id: 'b-step', name: { en: 'StepUp', bn: 'স্টেপআপ' } },
  { id: 'b-glow', name: { en: 'Glow & Co', bn: 'গ্লো অ্যান্ড কো' } },
  { id: 'b-nest', name: { en: 'Nest Home', bn: 'নেস্ট হোম' } },
  { id: 'b-volt', name: { en: 'Volt', bn: 'ভোল্ট' } },
  { id: 'b-tiny', name: { en: 'Tiny Tots', bn: 'টাইনি টটস' } },
  { id: 'b-play', name: { en: 'PlayField', bn: 'প্লেফিল্ড' } },
  { id: 'b-pata', name: { en: 'Pata Books', bn: 'পাতা বুকস' } },
]

const tk = (taka: number) => Math.round(taka * 100)

let seq = 0
function p(
  slug: string,
  en: string,
  bn: string,
  categoryId: string,
  brandId: string,
  image: string,
  bg: string,
  tags: string[],
  variants: [string, string, number, number?][],
  descEn: string,
  descBn: string,
): Product {
  seq += 1
  const id = `p-${seq}`
  return {
    id,
    slug,
    name: { en, bn },
    description: { en: descEn, bn: descBn },
    categoryId,
    brandId,
    image,
    bg,
    tags,
    active: true,
    variants: variants.map(([labelEn, labelBn, price, mrp], i) => ({
      id: `${id}-v${i + 1}`,
      sku: `HB-${String(seq).padStart(4, '0')}-${i + 1}`,
      label: { en: labelEn, bn: labelBn },
      pricePaisa: tk(price),
      mrpPaisa: mrp ? tk(mrp) : undefined,
    })),
  }
}

export const products: Product[] = [
  // Women's fashion
  p('tangail-saree', 'Tangail Cotton Saree', 'টাঙ্গাইল সুতি শাড়ি', 'c-women', 'b-tanti', '🥻', '#fee2e2', ['saree', 'sari', 'shari', 'tangail'],
    [['Red', 'লাল', 1850, 2200], ['Green', 'সবুজ', 1850, 2200], ['Blue', 'নীল', 1850, 2200]],
    'Handwoven Tangail cotton saree with a contrast border. 5.5 m with blouse piece.', 'কনট্রাস্ট পাড়ের তাঁতে বোনা টাঙ্গাইল সুতি শাড়ি। ব্লাউজ পিসসহ সাড়ে ৫ মিটার।'),
  p('jamdani-saree', 'Dhakai Jamdani Saree', 'ঢাকাই জামদানি শাড়ি', 'c-women', 'b-tanti', '🥻', '#ede9fe', ['saree', 'sari', 'jamdani'],
    [['Half-silk', 'হাফ সিল্ক', 6500, 7200], ['Full cotton', 'ফুল কটন', 4800]],
    'Traditional Jamdani with hand-woven motifs.', 'হাতে বোনা নকশার ঐতিহ্যবাহী জামদানি।'),
  p('kurti', 'Printed Cotton Kurti', 'প্রিন্টেড সুতি কুর্তি', 'c-women', 'b-thread', '👚', '#fce7f3', ['kurti', 'kurta', 'tops'],
    [['S', 'S', 950, 1100], ['M', 'M', 950, 1100], ['L', 'L', 950, 1100], ['XL', 'XL', 990, 1150]],
    'Breathable block-print kurti for everyday wear.', 'প্রতিদিন পরার উপযোগী আরামদায়ক ব্লক প্রিন্ট কুর্তি।'),
  p('three-piece', 'Unstitched Three-Piece', 'আনস্টিচড থ্রি-পিস', 'c-women', 'b-thread', '👗', '#fae8ff', ['three piece', 'salwar kameez', 'thri pis'],
    [['Standard', 'স্ট্যান্ডার্ড', 2450, 2800]],
    'Embroidered lawn three-piece with dupatta.', 'ওড়নাসহ এমব্রয়ডারি করা লন থ্রি-পিস।'),

  // Men's fashion
  p('panjabi', 'Cotton Panjabi', 'সুতি পাঞ্জাবি', 'c-men', 'b-tanti', '👘', '#e0f2fe', ['panjabi', 'punjabi', 'kurta'],
    [['M', 'M', 1650], ['L', 'L', 1650], ['XL', 'XL', 1650], ['XXL', 'XXL', 1750]],
    'Soft cotton panjabi with embroidered placket.', 'কারুকাজ করা প্ল্যাকেটসহ নরম সুতি পাঞ্জাবি।'),
  p('formal-shirt', 'Slim-fit Formal Shirt', 'স্লিম-ফিট ফরমাল শার্ট', 'c-men', 'b-thread', '👔', '#dbeafe', ['shirt', 'formal'],
    [['S', 'S', 1290, 1490], ['M', 'M', 1290, 1490], ['L', 'L', 1290, 1490], ['XL', 'XL', 1290, 1490]],
    'Wrinkle-resistant cotton-blend office shirt.', 'ভাঁজ-প্রতিরোধী কটন-ব্লেন্ড অফিস শার্ট।'),
  p('polo-tshirt', 'Polo T-Shirt', 'পোলো টি-শার্ট', 'c-men', 'b-thread', '👕', '#dcfce7', ['t shirt', 'tshirt', 'polo', 'genji'],
    [['M', 'M', 690], ['L', 'L', 690], ['XL', 'XL', 690]],
    'Pique cotton polo in solid colours.', 'একরঙা পিকে কটন পোলো।'),
  p('lungi', 'Checked Cotton Lungi', 'চেক সুতি লুঙ্গি', 'c-men', 'b-tanti', '🧣', '#cffafe', ['lungi', 'lungee'],
    [['Standard', 'স্ট্যান্ডার্ড', 480]],
    'Handloom checked lungi, colour-fast.', 'রং পাকা তাঁতের চেক লুঙ্গি।'),

  // Footwear and bags
  p('sneakers', 'Canvas Sneakers', 'ক্যানভাস স্নিকার্স', 'c-shoes', 'b-step', '👟', '#f1f5f9', ['juta', 'shoes', 'sneakers', 'keds'],
    [['EU 40', 'ইইউ ৪০', 1890, 2290], ['EU 41', 'ইইউ ৪১', 1890, 2290], ['EU 42', 'ইইউ ৪২', 1890, 2290], ['EU 43', 'ইইউ ৪৩', 1890, 2290]],
    'Lightweight lace-up canvas sneakers.', 'হালকা ফিতাওয়ালা ক্যানভাস স্নিকার্স।'),
  p('leather-sandal', 'Leather Sandal', 'চামড়ার স্যান্ডেল', 'c-shoes', 'b-step', '👡', '#ffedd5', ['juta', 'sandal', 'chappal'],
    [['EU 40', 'ইইউ ৪০', 1450], ['EU 41', 'ইইউ ৪১', 1450], ['EU 42', 'ইইউ ৪২', 1450]],
    'Genuine leather sandal with cushioned sole.', 'কুশন সোলসহ খাঁটি চামড়ার স্যান্ডেল।'),
  p('ladies-bag', 'Ladies Handbag', 'লেডিস হ্যান্ডব্যাগ', 'c-shoes', 'b-step', '👜', '#fef3c7', ['bag', 'handbag', 'purse'],
    [['Black', 'কালো', 2350], ['Tan', 'ট্যান', 2350]],
    'Structured tote with zip pocket.', 'জিপ পকেটসহ টোট ব্যাগ।'),
  p('backpack', 'Laptop Backpack', 'ল্যাপটপ ব্যাকপ্যাক', 'c-shoes', 'b-step', '🎒', '#e2e8f0', ['bag', 'backpack', 'school bag'],
    [['15.6 inch', '১৫.৬ ইঞ্চি', 1990, 2400]],
    'Water-resistant backpack with padded laptop sleeve.', 'প্যাডেড ল্যাপটপ পকেটসহ পানি-প্রতিরোধী ব্যাকপ্যাক।'),

  // Beauty
  p('lipstick', 'Matte Lipstick', 'ম্যাট লিপস্টিক', 'c-care', 'b-glow', '💄', '#ffe4e6', ['lipstick', 'makeup'],
    [['Ruby', 'রুবি', 550], ['Nude', 'নুড', 550], ['Rose', 'রোজ', 550]],
    'Long-wear matte lipstick.', 'দীর্ঘস্থায়ী ম্যাট লিপস্টিক।'),
  p('attar', 'Oud Attar', 'উদ আতর', 'c-care', 'b-glow', '🌸', '#f5d0fe', ['attar', 'ator', 'perfume', 'scent'],
    [['6 ml', '৬ মিলি', 650], ['12 ml', '১২ মিলি', 1200]],
    'Alcohol-free oud attar.', 'অ্যালকোহলমুক্ত উদ আতর।'),
  p('face-wash', 'Neem Face Wash', 'নিম ফেসওয়াশ', 'c-care', 'b-glow', '🧴', '#d9f99d', ['face wash', 'facewash', 'skincare'],
    [['100 ml', '১০০ মিলি', 280]],
    'Gentle neem face wash for oily skin.', 'তৈলাক্ত ত্বকের জন্য কোমল নিম ফেসওয়াশ।'),

  // Home and living
  p('bedsheet', 'Cotton Bedsheet Set', 'সুতি বেডশিট সেট', 'c-living', 'b-nest', '🛏️', '#e0e7ff', ['bedsheet', 'chador', 'bed cover'],
    [['Double', 'ডাবল', 1650], ['King', 'কিং', 1950, 2200]],
    'Bedsheet with two pillow covers, 100% cotton.', 'দুটি বালিশের কভারসহ ১০০% সুতি বেডশিট।'),
  p('nakshi-kantha', 'Nakshi Kantha', 'নকশি কাঁথা', 'c-living', 'b-tanti', '🧵', '#fef9c3', ['kantha', 'nakshi', 'quilt'],
    [['Double', 'ডাবল', 3500, 3900]],
    'Hand-stitched Nakshi Kantha from Jamalpur artisans.', 'জামালপুরের কারিগরদের হাতে সেলাই করা নকশি কাঁথা।'),
  p('nonstick-pan', 'Non-stick Fry Pan', 'ননস্টিক ফ্রাই প্যান', 'c-living', 'b-nest', '🍳', '#e5e7eb', ['pan', 'kadai', 'cookware'],
    [['24 cm', '২৪ সেমি', 1350], ['28 cm', '২৮ সেমি', 1650]],
    'Granite-coated pan, induction-ready.', 'গ্রানাইট কোটিং, ইন্ডাকশনে চলে।'),
  p('scented-candle', 'Scented Candle Set', 'সুগন্ধি মোমবাতি সেট', 'c-living', 'b-nest', '🕯️', '#fef3c7', ['candle', 'mombati', 'decor'],
    [['3 pcs', '৩ পিস', 650]],
    'Soy wax candles: jasmine, sandalwood, lemongrass.', 'সয় ওয়াক্স মোমবাতি: বেলি, চন্দন, লেমনগ্রাস।'),

  // Electronics
  p('earbuds', 'Wireless Earbuds', 'ওয়্যারলেস ইয়ারবাডস', 'c-elec', 'b-volt', '🎧', '#e2e8f0', ['earbuds', 'earphone', 'headphone'],
    [['Black', 'কালো', 1990, 2490], ['White', 'সাদা', 1990, 2490]],
    'Bluetooth 5.3 earbuds, 30-hour battery with case.', 'ব্লুটুথ ৫.৩, কেসসহ ৩০ ঘণ্টা ব্যাটারি।'),
  p('power-bank', 'Power Bank 10000 mAh', 'পাওয়ার ব্যাংক ১০০০০ মিলিঅ্যাম্প', 'c-elec', 'b-volt', '🔋', '#dcfce7', ['power bank', 'charger'],
    [['Standard', 'স্ট্যান্ডার্ড', 1450]],
    '20 W fast-charging power bank.', '২০ ওয়াট ফাস্ট চার্জিং পাওয়ার ব্যাংক।'),
  p('smartwatch', 'Fitness Smartwatch', 'ফিটনেস স্মার্টওয়াচ', 'c-elec', 'b-volt', '⌚', '#dbeafe', ['ghori', 'watch', 'smartwatch'],
    [['Black', 'কালো', 3290, 3990]],
    'Heart-rate, sleep and step tracking. 7-day battery.', 'হার্ট রেট, ঘুম ও স্টেপ ট্র্যাকিং। ৭ দিনের ব্যাটারি।'),
  p('rechargeable-fan', 'Rechargeable Table Fan', 'রিচার্জেবল টেবিল ফ্যান', 'c-elec', 'b-volt', '🌬️', '#cffafe', ['fan', 'pakha', 'charger fan'],
    [['12 inch', '১২ ইঞ্চি', 2850]],
    'Runs up to 6 hours on battery during load-shedding.', 'লোডশেডিংয়ে ব্যাটারিতে ৬ ঘণ্টা পর্যন্ত চলে।'),

  // Kids and baby
  p('teddy', 'Plush Teddy Bear', 'টেডি বিয়ার', 'c-kids', 'b-tiny', '🧸', '#fed7aa', ['teddy', 'toy', 'khelna', 'putul'],
    [['Medium', 'মাঝারি', 750], ['Large', 'বড়', 1250]],
    'Soft, washable plush toy.', 'নরম, ধোয়া যায় এমন খেলনা।'),
  p('baby-diapers', 'Baby Diapers', 'বেবি ডায়াপার', 'c-kids', 'b-tiny', '🍼', '#e0f2fe', ['diaper', 'baby'],
    [['S (40 pcs)', 'S (৪০টি)', 1150], ['M (36 pcs)', 'M (৩৬টি)', 1150], ['L (32 pcs)', 'L (৩২টি)', 1150]],
    'Breathable pant-style diapers.', 'বাতাস চলাচলকারী প্যান্ট ডায়াপার।'),
  p('kids-frock', "Girls' Cotton Frock", 'মেয়েদের সুতি ফ্রক', 'c-kids', 'b-tiny', '👗', '#fce7f3', ['frock', 'kids dress', 'jama'],
    [['2–3 years', '২–৩ বছর', 850], ['4–5 years', '৪–৫ বছর', 850], ['6–7 years', '৬–৭ বছর', 900]],
    'Printed cotton party frock.', 'প্রিন্টেড সুতি পার্টি ফ্রক।'),

  // Sports
  p('cricket-bat', 'Kashmir Willow Cricket Bat', 'কাশ্মীর উইলো ক্রিকেট ব্যাট', 'c-sports', 'b-play', '🏏', '#fef3c7', ['bat', 'cricket'],
    [['Full size', 'ফুল সাইজ', 2200]],
    'Kashmir willow bat with grip.', 'গ্রিপসহ কাশ্মীর উইলো ব্যাট।'),
  p('football', 'Football (Size 5)', 'ফুটবল (সাইজ ৫)', 'c-sports', 'b-play', '⚽', '#f1f5f9', ['football', 'ball'],
    [['Size 5', 'সাইজ ৫', 950]],
    'Machine-stitched match football.', 'মেশিনে সেলাই করা ম্যাচ ফুটবল।'),
  p('yoga-mat', 'Yoga Mat', 'ইয়োগা ম্যাট', 'c-sports', 'b-play', '🧘', '#ccfbf1', ['yoga', 'mat', 'exercise'],
    [['6 mm', '৬ মিমি', 1250]],
    'Non-slip TPE mat with carry strap.', 'বহনের ফিতাসহ পিছলে না যাওয়া টিপিই ম্যাট।'),

  // Books and stationery
  p('story-collection', 'Bangla Short Story Collection', 'বাংলা ছোটগল্প সংকলন', 'c-books', 'b-pata', '📚', '#fef9c3', ['boi', 'book', 'golpo'],
    [['Paperback', 'পেপারব্যাক', 450, 500]],
    'Classic Bangla short stories in one volume.', 'এক খণ্ডে বাংলা ক্লাসিক ছোটগল্প।'),
  p('notebook', 'Ruled Notebooks', 'রুলড খাতা', 'c-books', 'b-pata', '📓', '#e0e7ff', ['khata', 'notebook', 'copy'],
    [['5 pcs', '৫টি', 250]],
    '200-page ruled notebooks.', '২০০ পৃষ্ঠার রুলড খাতা।'),
  p('pen-set', 'Gel Pen Set', 'জেল পেন সেট', 'c-books', 'b-pata', '🖊️', '#dbeafe', ['kolom', 'pen'],
    [['10 pcs', '১০টি', 180]],
    'Smooth 0.5 mm gel pens.', 'মসৃণ ০.৫ মিমি জেল পেন।'),

  // Groceries and fresh food
  p('miniket-rice', 'Miniket Rice', 'মিনিকেট চাল', 'c-grocery', 'b-chashi', '🍚', '#fef9c3', ['chal', 'chaal', 'rice'],
    [['5 kg', '৫ কেজি', 410, 440], ['10 kg', '১০ কেজি', 800, 860], ['25 kg', '২৫ কেজি', 1950]],
    'Polished, aromatic Miniket rice for everyday meals.', 'প্রতিদিনের রান্নার জন্য পরিষ্কার, সুগন্ধি মিনিকেট চাল।'),
  p('chinigura-rice', 'Chinigura Aromatic Rice', 'চিনিগুঁড়া সুগন্ধি চাল', 'c-grocery', 'b-chashi', '🍚', '#fef3c7', ['chal', 'polao', 'rice', 'pulao'],
    [['1 kg', '১ কেজি', 155], ['2 kg', '২ কেজি', 300, 320]],
    'Small-grain aromatic rice for polao and payesh.', 'পোলাও ও পায়েসের জন্য ছোট দানার সুগন্ধি চাল।'),
  p('masoor-dal', 'Masoor Dal (Red Lentil)', 'মসুর ডাল', 'c-grocery', 'b-hb', '🫘', '#ffedd5', ['dal', 'daal', 'lentil'],
    [['1 kg', '১ কেজি', 135], ['2 kg', '২ কেজি', 265]],
    'Fine-grain red lentils, cleaned and sorted.', 'পরিষ্কার ও বাছাই করা চিকন মসুর ডাল।'),
  p('moog-dal', 'Moog Dal', 'মুগ ডাল', 'c-grocery', 'b-hb', '🫘', '#fef08a', ['dal', 'daal', 'mung', 'moong', 'lentil'],
    [['1 kg', '১ কেজি', 175]],
    'Roasted golden moog dal.', 'ভাজা সোনালি মুগ ডাল।'),
  p('atta', 'Whole Wheat Atta', 'লাল আটা', 'c-grocery', 'b-teer', '🌾', '#f5f5f4', ['ata', 'atta', 'flour', 'ruti'],
    [['2 kg', '২ কেজি', 130, 140], ['5 kg', '৫ কেজি', 315]],
    'Stone-ground whole wheat flour for soft ruti.', 'নরম রুটির জন্য জাঁতায় ভাঙা লাল আটা।'),

  p('soybean-oil', 'Fortified Soybean Oil', 'সয়াবিন তেল', 'c-grocery', 'b-teer', '🫗', '#fef9c3', ['tel', 'oil', 'soyabean'],
    [['1 L', '১ লিটার', 189], ['2 L', '২ লিটার', 375], ['5 L', '৫ লিটার', 925, 950]],
    'Vitamin-A fortified refined soybean oil.', 'ভিটামিন-এ সমৃদ্ধ পরিশোধিত সয়াবিন তেল।'),
  p('mustard-oil', 'Mustard Oil', 'সরিষার তেল', 'c-grocery', 'b-radhuni', '🫗', '#fde68a', ['tel', 'oil', 'shorisha', 'sorisha'],
    [['500 ml', '৫০০ মিলি', 160], ['1 L', '১ লিটার', 310]],
    'Cold-pressed pungent mustard oil.', 'ঘানিতে ভাঙা ঝাঁঝালো সরিষার তেল।'),
  p('turmeric', 'Turmeric Powder', 'হলুদ গুঁড়া', 'c-grocery', 'b-radhuni', '🟡', '#fef08a', ['holud', 'haldi', 'turmeric', 'masala', 'spice'],
    [['100 g', '১০০ গ্রাম', 70], ['200 g', '২০০ গ্রাম', 135]],
    'Pure ground turmeric.', 'খাঁটি হলুদ গুঁড়া।'),
  p('chili-powder', 'Chili Powder', 'মরিচ গুঁড়া', 'c-grocery', 'b-radhuni', '🌶️', '#fee2e2', ['morich', 'chili', 'masala', 'spice'],
    [['100 g', '১০০ গ্রাম', 80], ['200 g', '২০০ গ্রাম', 155]],
    'Hot red chili powder.', 'ঝাল লাল মরিচ গুঁড়া।'),
  p('sugar', 'White Sugar', 'চিনি', 'c-grocery', 'b-teer', '🧂', '#f1f5f9', ['chini', 'sugar'],
    [['1 kg', '১ কেজি', 135]],
    'Refined white sugar.', 'পরিশোধিত সাদা চিনি।'),
  p('salt', 'Iodized Salt', 'আয়োডিনযুক্ত লবণ', 'c-grocery', 'b-teer', '🧂', '#e0f2fe', ['lobon', 'labon', 'salt', 'noon'],
    [['1 kg', '১ কেজি', 42]],
    'Iodized vacuum-evaporated salt.', 'আয়োডিনযুক্ত লবণ।'),

  p('potato', 'Potato (Diamond)', 'আলু (ডায়মন্ড)', 'c-fresh', 'b-hb', '🥔', '#fef3c7', ['alu', 'aloo', 'potato'],
    [['1 kg', '১ কেজি', 45], ['3 kg', '৩ কেজি', 130]],
    'Farm-fresh Diamond potatoes.', 'খামার থেকে তাজা ডায়মন্ড আলু।'),
  p('onion', 'Local Onion', 'দেশি পেঁয়াজ', 'c-fresh', 'b-hb', '🧅', '#fce7f3', ['peyaj', 'piyaj', 'onion', 'pyaz'],
    [['1 kg', '১ কেজি', 90], ['2 kg', '২ কেজি', 175]],
    'Pungent local onions.', 'ঝাঁঝালো দেশি পেঁয়াজ।'),
  p('green-chili', 'Green Chili', 'কাঁচা মরিচ', 'c-fresh', 'b-hb', '🌶️', '#dcfce7', ['kacha morich', 'morich', 'chili'],
    [['250 g', '২৫০ গ্রাম', 40]],
    'Fresh green chilies.', 'তাজা কাঁচা মরিচ।'),
  p('tomato', 'Tomato', 'টমেটো', 'c-fresh', 'b-hb', '🍅', '#fee2e2', ['tometo', 'tomato'],
    [['500 g', '৫০০ গ্রাম', 60]],
    'Ripe red tomatoes.', 'পাকা লাল টমেটো।'),
  p('lau', 'Bottle Gourd', 'লাউ', 'c-fresh', 'b-hb', '🥒', '#d9f99d', ['lau', 'gourd'],
    [['1 pc', '১ পিস', 65]],
    'Tender bottle gourd.', 'কচি লাউ।'),

  p('banana', 'Sagor Banana', 'সাগর কলা', 'c-fresh', 'b-hb', '🍌', '#fef9c3', ['kola', 'banana'],
    [['12 pcs', '১২ পিস', 120]],
    'Sweet ripe Sagor bananas.', 'মিষ্টি পাকা সাগর কলা।'),
  p('mango', 'Himsagar Mango', 'হিমসাগর আম', 'c-fresh', 'b-hb', '🥭', '#fed7aa', ['aam', 'am', 'mango'],
    [['1 kg', '১ কেজি', 160]],
    'Seasonal Himsagar mangoes from Rajshahi.', 'রাজশাহীর মৌসুমি হিমসাগর আম।'),
  p('apple', 'Fuji Apple', 'ফুজি আপেল', 'c-fresh', 'b-hb', '🍎', '#fecaca', ['apel', 'apple'],
    [['1 kg', '১ কেজি', 340, 360]],
    'Crisp imported Fuji apples.', 'মচমচে আমদানিকৃত ফুজি আপেল।'),

  p('rui-fish', 'Rui Fish', 'রুই মাছ', 'c-fresh', 'b-hb', '🐟', '#e0f2fe', ['mach', 'maach', 'fish', 'rui', 'rohu'],
    [['1 kg (cut)', '১ কেজি (কাটা)', 420], ['2 kg (whole)', '২ কেজি (আস্ত)', 780]],
    'Fresh Rui, cleaned and cut on request.', 'তাজা রুই মাছ, চাহিদামতো কেটে দেওয়া হয়।'),
  p('hilsa', 'Padma Hilsa', 'পদ্মার ইলিশ', 'c-fresh', 'b-hb', '🐟', '#cffafe', ['ilish', 'hilsa', 'mach', 'fish'],
    [['~1 kg (1 pc)', '~১ কেজি (১ পিস)', 1650, 1800]],
    'Wild-caught Padma river hilsa.', 'পদ্মা নদীর ইলিশ।'),
  p('broiler-chicken', 'Broiler Chicken', 'ব্রয়লার মুরগি', 'c-fresh', 'b-hb', '🍗', '#ffedd5', ['murgi', 'chicken', 'broiler'],
    [['1 kg (skinless)', '১ কেজি (চামড়া ছাড়া)', 320]],
    'Dressed broiler chicken, skinless.', 'চামড়া ছাড়া পরিষ্কার ব্রয়লার মুরগি।'),
  p('beef', 'Beef (Bone-in)', 'গরুর মাংস', 'c-fresh', 'b-hb', '🥩', '#fecdd3', ['gorur mangsho', 'mangsho', 'beef', 'meat'],
    [['1 kg', '১ কেজি', 780]],
    'Fresh halal beef with bone.', 'হাড়সহ তাজা হালাল গরুর মাংস।'),

  p('milk', 'Pasteurized Milk', 'পাস্তুরিত দুধ', 'c-fresh', 'b-aarong', '🥛', '#f8fafc', ['dudh', 'milk'],
    [['500 ml', '৫০০ মিলি', 50], ['1 L', '১ লিটার', 95]],
    'Fresh pasteurized liquid milk.', 'তাজা পাস্তুরিত তরল দুধ।'),
  p('eggs', 'Farm Eggs (Brown)', 'ফার্মের ডিম (লাল)', 'c-fresh', 'b-hb', '🥚', '#fef3c7', ['dim', 'deem', 'egg', 'anda'],
    [['12 pcs', '১২ পিস', 150], ['30 pcs', '৩০ পিস', 365]],
    'Fresh brown farm eggs.', 'তাজা লাল ফার্মের ডিম।'),
  p('doi', 'Sweet Yogurt (Mishti Doi)', 'মিষ্টি দই', 'c-fresh', 'b-aarong', '🍮', '#fde68a', ['doi', 'dahi', 'yogurt', 'curd'],
    [['500 g', '৫০০ গ্রাম', 130]],
    'Traditional sweet yogurt.', 'ঐতিহ্যবাহী মিষ্টি দই।'),

  p('tea', 'Black Tea', 'কালো চা', 'c-grocery', 'b-ispahani', '🍵', '#fee2e2', ['cha', 'chai', 'tea'],
    [['200 g', '২০০ গ্রাম', 160], ['400 g', '৪০০ গ্রাম', 310]],
    'Strong Sylhet black tea.', 'কড়া সিলেটি কালো চা।'),
  p('chanachur', 'Hot Chanachur', 'ঝাল চানাচুর', 'c-grocery', 'b-pran', '🥜', '#ffedd5', ['chanachur', 'snacks', 'chips'],
    [['150 g', '১৫০ গ্রাম', 45], ['350 g', '৩৫০ গ্রাম', 95]],
    'Crunchy spicy snack mix.', 'মচমচে ঝাল চানাচুর।'),
  p('mango-juice', 'Mango Fruit Drink', 'ম্যাংগো জুস', 'c-grocery', 'b-pran', '🧃', '#fed7aa', ['juice', 'drink', 'aam'],
    [['250 ml', '২৫০ মিলি', 30], ['1 L', '১ লিটার', 110]],
    'Mango fruit drink.', 'আমের পানীয়।'),

  p('dishwash', 'Dishwashing Liquid', 'ডিশওয়াশ লিকুইড', 'c-home', 'b-vim', '🧽', '#dcfce7', ['dishwash', 'vim', 'thala'],
    [['500 ml', '৫০০ মিলি', 115]],
    'Lemon dishwashing liquid.', 'লেবুর ঘ্রাণযুক্ত ডিশওয়াশ।'),
  p('detergent', 'Detergent Powder', 'ডিটারজেন্ট পাউডার', 'c-home', 'b-hb', '🫧', '#dbeafe', ['detergent', 'surf', 'kapor', 'washing powder'],
    [['1 kg', '১ কেজি', 190], ['2 kg', '২ কেজি', 370]],
    'Washing powder for hand and machine wash.', 'হাতে ও মেশিনে ধোয়ার পাউডার।'),

  p('soap', 'Beauty Soap', 'বিউটি সাবান', 'c-care', 'b-lux', '🧼', '#fce7f3', ['saban', 'shaban', 'soap'],
    [['100 g', '১০০ গ্রাম', 65], ['3 x 100 g', '৩ x ১০০ গ্রাম', 185, 195]],
    'Fragrant beauty soap.', 'সুগন্ধি বিউটি সাবান।'),
  p('toothpaste', 'Toothpaste', 'টুথপেস্ট', 'c-care', 'b-hb', '🪥', '#e0f2fe', ['toothpaste', 'dat', 'paste'],
    [['150 g', '১৫০ গ্রাম', 140]],
    'Fluoride toothpaste.', 'ফ্লোরাইডযুক্ত টুথপেস্ট।'),
]

/** Initial on-hand stock per variant, for the mock backend. */
export function seedStock(): Record<string, number> {
  const stock: Record<string, number> = {}
  for (const prod of products) {
    for (const v of prod.variants) {
      // Deterministic spread, with a few low and out-of-stock variants.
      const n = (Number(prod.id.slice(2)) * 17 + v.sku.charCodeAt(v.sku.length - 1) * 13) % 40
      stock[v.id] = prod.slug === 'hilsa' ? 3 : prod.slug === 'mango' ? 0 : n + 2
    }
  }
  return stock
}
