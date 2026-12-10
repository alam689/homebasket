import { Link, useParams } from 'react-router-dom'
import { useI18n, type MessageKey } from '../lib/i18n'
import NotFound from './NotFound'

/**
 * Sale, refund, return and delivery terms. Digital Commerce Operation
 * Guidelines 2021 require them in Bengali, so the Bangla text always shows.
 * Draft wording: counsel must approve before launch.
 */
const POLICIES: Record<string, { title: MessageKey; bn: string[]; en: string[] }> = {
  delivery: {
    title: 'policy.delivery',
    bn: [
      'মূল্য পরিশোধের পর একই শহরে সর্বোচ্চ ৫ দিনে এবং ভিন্ন শহরে সর্বোচ্চ ১০ দিনে পণ্য ডেলিভারি দেওয়া হবে।',
      'অগ্রিম পরিশোধিত অর্ডার ৪৮ ঘণ্টার মধ্যে ডেলিভারি প্রতিষ্ঠানের কাছে হস্তান্তর করা হবে এবং এসএমএস, ইমেইল বা ফোনে আপনাকে জানানো হবে।',
      'ডেলিভারি চার্জ: ঢাকা সিটির ভেতরে ৳৬০, ঢাকার উপকণ্ঠে ৳১০০, ঢাকার বাইরে ৳১৩০।',
      'ডেলিভারির সময় ওটিপি বা ছবির মাধ্যমে প্রাপ্তি নিশ্চিত করা হবে। সর্বোচ্চ ৩ বার চেষ্টা করা হবে।',
    ],
    en: [
      'After payment, delivery within 5 days in the same city and within 10 days to a different city.',
      'Prepaid orders are handed to the delivery service within 48 hours, and we notify you by SMS, email or phone.',
      'Delivery fee: ৳60 inside Dhaka City, ৳100 in Dhaka suburbs, ৳130 outside Dhaka.',
      'Delivery is confirmed by OTP or photo. We make up to 3 attempts.',
    ],
  },
  refund: {
    title: 'policy.refund',
    bn: [
      'ডেলিভারির ৭ দিনের মধ্যে ক্ষতিগ্রস্ত, ভুল, মেয়াদোত্তীর্ণ বা মানহীন পণ্য ফেরত দেওয়া যাবে।',
      'না পরা ও ট্যাগসহ পোশাক ও জুতা ৭ দিনের মধ্যে সাইজ বদল বা ফেরত দেওয়া যাবে।',
      'ফেরত পণ্য যাচাইয়ের পর মূল পেমেন্ট পদ্ধতিতে (বিকাশ বা ব্যাংক/মোবাইল ব্যাংকিং) রিফান্ড দেওয়া হবে।',
      'রিফান্ডের কোনো চার্জ থাকলে তা হোমবাস্কেট বহন করবে; গ্রাহকের কাছ থেকে কাটা হবে না।',
      'পণ্য পাঠানোর আগে অর্ডার বাতিল করলে অগ্রিম পরিশোধিত পুরো অর্থ ফেরত দেওয়া হবে।',
    ],
    en: [
      'Damaged, wrong, expired or poor-quality items can be returned within 7 days of delivery.',
      'Unworn clothing and footwear with tags can be exchanged for another size or returned within 7 days.',
      'After inspection, we refund to the original payment method (bKash, or bank/mobile banking).',
      'Homebusket bears any refund charge. Nothing is deducted from the customer.',
      'If you cancel before dispatch, we refund the full prepaid amount.',
    ],
  },
  terms: {
    title: 'policy.terms',
    bn: [
      'সকল মূল্য বাংলাদেশি টাকায় এবং ভ্যাটসহ প্রদর্শিত।',
      'বিকাশ পেমেন্টের জন্য অর্ডারের পণ্য ১৫ মিনিট সংরক্ষিত থাকে। এর মধ্যে পেমেন্ট না হলে অর্ডার স্বয়ংক্রিয়ভাবে বাতিল হয়।',
      'ক্যাশ অন ডেলিভারি অর্ডার ওটিপি দিয়ে নিশ্চিত করতে হয়। প্রতি অর্ডারে সর্বোচ্চ ৳১০,০০০ পর্যন্ত ক্যাশ অন ডেলিভারি প্রযোজ্য।',
      'বারবার ডেলিভারি গ্রহণে অস্বীকৃতি জানালে ক্যাশ অন ডেলিভারি সুবিধা বন্ধ হতে পারে।',
    ],
    en: [
      'All prices are in Bangladeshi taka and include VAT.',
      'For bKash payment, stock is held for 15 minutes. Unpaid orders are cancelled automatically after that.',
      'Cash-on-delivery orders are confirmed by OTP. Cash on delivery is limited to ৳10,000 per order.',
      'Repeatedly refusing deliveries can disable cash on delivery for the account.',
    ],
  },
  privacy: {
    title: 'policy.privacy',
    bn: [
      'অর্ডার ও ডেলিভারির জন্য আমরা আপনার নাম, মোবাইল নম্বর ও ঠিকানা সংগ্রহ করি।',
      'মার্কেটিং এসএমএস শুধু আপনার সম্মতিতে পাঠানো হয়, এবং যেকোনো সময় অ্যাকাউন্ট থেকে বন্ধ করা যায়।',
      'অ্যাকাউন্ট পেজ থেকে আপনার তথ্য ডাউনলোড বা মুছে ফেলার অনুরোধ করতে পারেন।',
      'ব্যক্তিগত উপাত্ত সুরক্ষা অধ্যাদেশ ২০২৫ অনুযায়ী তথ্য সংরক্ষণের মেয়াদ নির্ধারিত হবে।',
    ],
    en: [
      'We collect your name, mobile number and address to fulfil and deliver orders.',
      'Marketing SMS is sent only with your consent, which you can withdraw from your account at any time.',
      'You can download your data or request deletion from the Account page.',
      'Retention periods follow the Personal Data Protection Ordinance 2025.',
    ],
  },
}

export default function Policy() {
  const { kind = '' } = useParams()
  const { t, lang } = useI18n()
  const p = POLICIES[kind]
  if (!p) return <NotFound />
  return (
    <article className="card mx-auto max-w-3xl space-y-6 p-6 sm:p-8">
      <h1 className="text-2xl font-bold">{t(p.title)}</h1>
      <ol lang="bn" className="list-decimal space-y-2 pl-5 font-['Hind_Siliguri'] leading-relaxed">
        {p.bn.map((x) => <li key={x}>{x}</li>)}
      </ol>
      {lang === 'en' && (
        <>
          <h2 className="border-t border-slate-200 pt-4 text-sm font-semibold uppercase text-slate-500">English</h2>
          <ol className="list-decimal space-y-2 pl-5 leading-relaxed text-slate-700">
            {p.en.map((x) => <li key={x}>{x}</li>)}
          </ol>
        </>
      )}
      <p className="text-xs text-slate-400">
        Draft for legal review · <Link to="/" className="underline">{t('nav.home')}</Link>
      </p>
    </article>
  )
}
