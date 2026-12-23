import { createContext, useContext } from 'react';
import type { AuditLogEntry, Location, LocationInventoryRecord, RentalCategory, RentalItem } from './types';

export interface Profile {
  name: string;
  tagline: string;
  logo: string;
  phone: string;
  email: string;
  intro: string;
  heroTitle: string;
  heroAccent: string;
  heroBody: string;
  gallery: { image: string; alt: string }[];
  aboutTitle: string;
  aboutBody: string;
  aboutPhoto: string;
  footer: string;
  deliveryNote: string;
  estimateNote: string;
  approvalNote: string;
  deliveryFee: number;
  collectionFee: number;
  steps: { title: string; body: string }[];
}

export interface Business {
  revision: number;
  canManage?: boolean;
  history?: AuditLogEntry[];
  profile: Profile;
  locations: Location[];
  categories: RentalCategory[];
  items: RentalItem[];
  inventory: LocationInventoryRecord[];
}

export const BusinessContext = createContext<Business | null>(null);
export function useBusiness() {
  const data = useContext(BusinessContext);
  if (!data) throw new Error('Business data is unavailable');
  return data;
}

export async function loadBusiness(manage = false, draft?: Business): Promise<Business> {
  const response = await fetch(manage ? '/api/business/manage' : '/business.json', {
    method: draft ? 'PUT' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: draft && JSON.stringify(draft),
    cache: 'no-store',
  });
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw new Error('Could not load the website data. Please try again later.');
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Could not load business details.');
  return result;
}

export function businessDate(offset = 0) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })
    .format(Date.now() + offset * 86400000);
}
