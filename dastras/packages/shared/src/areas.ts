/** Areas for onboarding, the post wizard and seed data. Approximate sector centroids. */
export interface Area {
  city: 'Islamabad' | 'Rawalpindi' | 'Lahore' | 'Karachi';
  name: string;
  lat: number;
  lng: number;
}

export const AREAS: readonly Area[] = [
  { city: 'Islamabad', name: 'F-6', lat: 33.7294, lng: 73.0758 },
  { city: 'Islamabad', name: 'F-7', lat: 33.7205, lng: 73.056 },
  { city: 'Islamabad', name: 'F-8', lat: 33.7102, lng: 73.0384 },
  { city: 'Islamabad', name: 'F-10', lat: 33.6953, lng: 73.0144 },
  { city: 'Islamabad', name: 'F-11', lat: 33.6868, lng: 72.9894 },
  { city: 'Islamabad', name: 'G-6', lat: 33.7155, lng: 73.0889 },
  { city: 'Islamabad', name: 'G-8', lat: 33.6965, lng: 73.0512 },
  { city: 'Islamabad', name: 'G-9', lat: 33.6874, lng: 73.0339 },
  { city: 'Islamabad', name: 'G-10', lat: 33.6781, lng: 73.0143 },
  { city: 'Islamabad', name: 'G-11', lat: 33.6686, lng: 72.995 },
  { city: 'Islamabad', name: 'G-13', lat: 33.6496, lng: 72.9706 },
  { city: 'Islamabad', name: 'E-11', lat: 33.6992, lng: 72.9776 },
  { city: 'Islamabad', name: 'H-12', lat: 33.6425, lng: 72.9906 },
  { city: 'Islamabad', name: 'H-13', lat: 33.6383, lng: 72.9662 },
  { city: 'Islamabad', name: 'I-8', lat: 33.6683, lng: 73.0743 },
  { city: 'Islamabad', name: 'I-10', lat: 33.6489, lng: 73.0386 },
  { city: 'Islamabad', name: 'Blue Area', lat: 33.7104, lng: 73.0598 },
  { city: 'Islamabad', name: 'DHA Phase 2', lat: 33.5296, lng: 73.1523 },
  { city: 'Islamabad', name: 'Bahria Town', lat: 33.5145, lng: 73.0951 },
  { city: 'Rawalpindi', name: 'Saddar', lat: 33.5973, lng: 73.0479 },
  { city: 'Rawalpindi', name: 'Satellite Town', lat: 33.6382, lng: 73.0728 },
  { city: 'Rawalpindi', name: 'Chaklala Scheme 3', lat: 33.5948, lng: 73.0948 },
  { city: 'Lahore', name: 'Gulberg', lat: 31.5204, lng: 74.3487 },
  { city: 'Lahore', name: 'DHA Lahore', lat: 31.4697, lng: 74.4096 },
  { city: 'Lahore', name: 'Johar Town', lat: 31.4697, lng: 74.2728 },
  { city: 'Karachi', name: 'Clifton', lat: 24.8138, lng: 67.0299 },
  { city: 'Karachi', name: 'Gulshan-e-Iqbal', lat: 24.9204, lng: 67.0932 },
  { city: 'Karachi', name: 'DHA Karachi', lat: 24.8049, lng: 67.0645 },
];

export function findArea(name: string): Area | undefined {
  return AREAS.find((a) => a.name.toLowerCase() === name.toLowerCase());
}
