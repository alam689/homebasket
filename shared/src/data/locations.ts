import type { Area, DeliveryZone, District, Division, Upazila } from '../types'

/**
 * Location master. Addresses reference these ids instead of free text.
 * Sample subset; production loads the full list from the API.
 */
export const zones: DeliveryZone[] = [
  { id: 'z-dhaka', name: { en: 'Inside Dhaka City', bn: 'ঢাকা সিটির ভেতরে' }, feePaisa: 6000, sameCity: true },
  { id: 'z-suburb', name: { en: 'Dhaka Suburbs', bn: 'ঢাকার উপকণ্ঠ' }, feePaisa: 10000, sameCity: false },
  { id: 'z-outside', name: { en: 'Outside Dhaka', bn: 'ঢাকার বাইরে' }, feePaisa: 13000, sameCity: false },
]

export const divisions: Division[] = [
  { id: 'dv-dhaka', name: { en: 'Dhaka', bn: 'ঢাকা' } },
  { id: 'dv-ctg', name: { en: 'Chattogram', bn: 'চট্টগ্রাম' } },
  { id: 'dv-raj', name: { en: 'Rajshahi', bn: 'রাজশাহী' } },
]

export const districts: District[] = [
  { id: 'ds-dhaka', divisionId: 'dv-dhaka', name: { en: 'Dhaka', bn: 'ঢাকা' } },
  { id: 'ds-gazipur', divisionId: 'dv-dhaka', name: { en: 'Gazipur', bn: 'গাজীপুর' } },
  { id: 'ds-narayanganj', divisionId: 'dv-dhaka', name: { en: 'Narayanganj', bn: 'নারায়ণগঞ্জ' } },
  { id: 'ds-ctg', divisionId: 'dv-ctg', name: { en: 'Chattogram', bn: 'চট্টগ্রাম' } },
  { id: 'ds-cox', divisionId: 'dv-ctg', name: { en: "Cox's Bazar", bn: 'কক্সবাজার' } },
  { id: 'ds-raj', divisionId: 'dv-raj', name: { en: 'Rajshahi', bn: 'রাজশাহী' } },
]

export const upazilas: Upazila[] = [
  { id: 'up-dhanmondi', districtId: 'ds-dhaka', name: { en: 'Dhanmondi', bn: 'ধানমন্ডি' } },
  { id: 'up-gulshan', districtId: 'ds-dhaka', name: { en: 'Gulshan', bn: 'গুলশান' } },
  { id: 'up-mirpur', districtId: 'ds-dhaka', name: { en: 'Mirpur', bn: 'মিরপুর' } },
  { id: 'up-uttara', districtId: 'ds-dhaka', name: { en: 'Uttara', bn: 'উত্তরা' } },
  { id: 'up-savar', districtId: 'ds-dhaka', name: { en: 'Savar', bn: 'সাভার' } },
  { id: 'up-gazipur-sadar', districtId: 'ds-gazipur', name: { en: 'Gazipur Sadar', bn: 'গাজীপুর সদর' } },
  { id: 'up-tongi', districtId: 'ds-gazipur', name: { en: 'Tongi', bn: 'টঙ্গী' } },
  { id: 'up-ng-sadar', districtId: 'ds-narayanganj', name: { en: 'Narayanganj Sadar', bn: 'নারায়ণগঞ্জ সদর' } },
  { id: 'up-panchlaish', districtId: 'ds-ctg', name: { en: 'Panchlaish', bn: 'পাঁচলাইশ' } },
  { id: 'up-double', districtId: 'ds-ctg', name: { en: 'Double Mooring', bn: 'ডবলমুরিং' } },
  { id: 'up-cox-sadar', districtId: 'ds-cox', name: { en: "Cox's Bazar Sadar", bn: 'কক্সবাজার সদর' } },
  { id: 'up-boalia', districtId: 'ds-raj', name: { en: 'Boalia', bn: 'বোয়ালিয়া' } },
]

export const areas: Area[] = [
  { id: 'ar-dhanmondi-27', upazilaId: 'up-dhanmondi', name: { en: 'Road 27', bn: 'রোড ২৭' }, zoneId: 'z-dhaka' },
  { id: 'ar-jigatola', upazilaId: 'up-dhanmondi', name: { en: 'Jigatola', bn: 'জিগাতলা' }, zoneId: 'z-dhaka' },
  { id: 'ar-gulshan-1', upazilaId: 'up-gulshan', name: { en: 'Gulshan 1', bn: 'গুলশান ১' }, zoneId: 'z-dhaka' },
  { id: 'ar-banani', upazilaId: 'up-gulshan', name: { en: 'Banani', bn: 'বনানী' }, zoneId: 'z-dhaka' },
  { id: 'ar-mirpur-10', upazilaId: 'up-mirpur', name: { en: 'Mirpur 10', bn: 'মিরপুর ১০' }, zoneId: 'z-dhaka' },
  { id: 'ar-pallabi', upazilaId: 'up-mirpur', name: { en: 'Pallabi', bn: 'পল্লবী' }, zoneId: 'z-dhaka' },
  { id: 'ar-uttara-7', upazilaId: 'up-uttara', name: { en: 'Sector 7', bn: 'সেক্টর ৭' }, zoneId: 'z-dhaka' },
  { id: 'ar-savar-bazar', upazilaId: 'up-savar', name: { en: 'Savar Bazar', bn: 'সাভার বাজার' }, zoneId: 'z-suburb' },
  { id: 'ar-joydebpur', upazilaId: 'up-gazipur-sadar', name: { en: 'Joydebpur', bn: 'জয়দেবপুর' }, zoneId: 'z-suburb' },
  { id: 'ar-tongi-station', upazilaId: 'up-tongi', name: { en: 'Station Road', bn: 'স্টেশন রোড' }, zoneId: 'z-suburb' },
  { id: 'ar-chashara', upazilaId: 'up-ng-sadar', name: { en: 'Chashara', bn: 'চাষাড়া' }, zoneId: 'z-suburb' },
  { id: 'ar-gec', upazilaId: 'up-panchlaish', name: { en: 'GEC Circle', bn: 'জিইসি মোড়' }, zoneId: 'z-outside' },
  { id: 'ar-agrabad', upazilaId: 'up-double', name: { en: 'Agrabad', bn: 'আগ্রাবাদ' }, zoneId: 'z-outside' },
  { id: 'ar-kolatoli', upazilaId: 'up-cox-sadar', name: { en: 'Kolatoli', bn: 'কলাতলী' }, zoneId: 'z-outside' },
  { id: 'ar-shaheb-bazar', upazilaId: 'up-boalia', name: { en: 'Shaheb Bazar', bn: 'সাহেব বাজার' }, zoneId: 'z-outside' },
]

export const zoneById = (id: string) => zones.find((z) => z.id === id)
export const areaById = (id: string) => areas.find((a) => a.id === id)
export const upazilaById = (id: string) => upazilas.find((u) => u.id === id)
export const districtById = (id: string) => districts.find((d) => d.id === id)
export const divisionById = (id: string) => divisions.find((d) => d.id === id)
