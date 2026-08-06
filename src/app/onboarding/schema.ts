import { z } from 'zod';
import { SENIORITY_LEVELS, REMOTE_MODES, COMPANY_SIZES, DEALBREAKERS } from '@/lib/types';

const seniorityEnum = z.enum(SENIORITY_LEVELS);
const remoteModeEnum = z.enum(REMOTE_MODES);
const companySizeEnum = z.enum(COMPANY_SIZES);
const dealbreakerEnum = z.enum(DEALBREAKERS);

const freeTextItem = z.string().trim().min(1).max(120);

/**
 * Single source of truth for every structured profile field the onboarding
 * flow (and the Settings page, via `ProfileForm`) can write. Individual step
 * schemas are `.pick()`ed from this so there's no duplicated validation.
 */
export const profileFieldsSchema = z.object({
  target_titles: z.array(freeTextItem).max(25),
  seniority: z.array(seniorityEnum).max(SENIORITY_LEVELS.length),
  industries: z.array(freeTextItem).max(25),
  locations: z.array(freeTextItem).max(25),
  remote_modes: z.array(remoteModeEnum).max(REMOTE_MODES.length),
  min_salary: z
    .number()
    .int('Enter a whole number.')
    .min(0, 'Salary cannot be negative.')
    .max(10_000_000, "That salary doesn't look right.")
    .nullable(),
  salary_currency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, 'Use a 3-letter currency code, e.g. USD.')
    .transform((value) => value.toUpperCase()),
  company_sizes: z.array(companySizeEnum).max(COMPANY_SIZES.length),
  dealbreakers: z.array(dealbreakerEnum).max(DEALBREAKERS.length),
});

export type ProfileFields = z.infer<typeof profileFieldsSchema>;

export const titlesStepSchema = profileFieldsSchema.pick({ target_titles: true, seniority: true });
export type TitlesStepValue = z.infer<typeof titlesStepSchema>;

export const industriesStepSchema = profileFieldsSchema.pick({ industries: true });
export type IndustriesStepValue = z.infer<typeof industriesStepSchema>;

export const locationsStepSchema = profileFieldsSchema.pick({ locations: true, remote_modes: true });
export type LocationsStepValue = z.infer<typeof locationsStepSchema>;

export const salaryStepSchema = profileFieldsSchema.pick({ min_salary: true, salary_currency: true });
export type SalaryStepValue = z.infer<typeof salaryStepSchema>;

export const companySizeStepSchema = profileFieldsSchema.pick({ company_sizes: true });
export type CompanySizeStepValue = z.infer<typeof companySizeStepSchema>;

export const dealbreakersStepSchema = profileFieldsSchema.pick({ dealbreakers: true });
export type DealbreakersStepValue = z.infer<typeof dealbreakersStepSchema>;
