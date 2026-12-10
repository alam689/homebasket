import type { Slide } from '../types'

/** The home page slider's starting slides. Images are in storefront/public/slides/. */
export const seedSlides = (): Slide[] => [
  {
    id: 'sl-1',
    image: 'slides/learning-books.jpg',
    title: { en: 'Learn and play with Zayan', bn: 'জায়ানের সাথে খেলতে খেলতে শেখা' },
    subtitle: { en: 'Magic water books and talking learning books for ages 3+', bn: '৩+ বয়সের জন্য ম্যাজিক ওয়াটার বই ও কথা বলা শেখার বই' },
    link: '/c/kids-baby',
    active: true,
  },
  {
    id: 'sl-2',
    image: 'slides/mixer-grinder.jpg',
    title: { en: 'Your kitchen, made easy', bn: 'রান্নাঘরের কাজ এখন সহজ' },
    subtitle: { en: 'Mixer grinders and kitchen appliances', bn: 'মিক্সার গ্রাইন্ডার ও কিচেন অ্যাপ্লায়েন্স' },
    link: '/c/home-living',
    active: true,
  },
  {
    id: 'sl-3',
    image: 'slides/dates.jpg',
    title: { en: 'Premium dates', bn: 'প্রিমিয়াম খেজুর' },
    subtitle: { en: 'Soft, rich dates for every day', bn: 'প্রতিদিনের জন্য নরম, সুস্বাদু খেজুর' },
    link: '/c/groceries',
    active: true,
  },
  {
    id: 'sl-4',
    image: 'slides/cat-litter-box.jpg',
    title: { en: 'Everything for your cat', bn: 'আপনার বিড়ালের সবকিছু' },
    subtitle: { en: 'Litter boxes, scoops and more', bn: 'লিটার বক্স, স্কুপ ও আরও অনেক কিছু' },
    link: '/products',
    active: true,
  },
  {
    id: 'sl-5',
    image: 'slides/pet-tent.jpg',
    title: { en: 'A cosy corner for your pet', bn: 'পোষা প্রাণীর আরামের কোণ' },
    subtitle: { en: 'Foldable mesh pet tents', bn: 'ভাঁজ করা যায় এমন মেশ পেট টেন্ট' },
    link: '/products',
    active: true,
  },
]
