// Moved to src/lib/location/country.ts so the scorer can use it too (a remote
// job in another country is not a location match). Re-exported here so the
// feed's imports keep working.
export { parseCountry } from '@/lib/location/country';
