import { describe, expect, it } from 'vitest';
import { detectSkills, namedSkills, skillsCoverageScore } from '../skills';

describe('detectSkills', () => {
  it('finds tokens with punctuation intact', () => {
    const s = detectSkills('Built services in Node.js and C#, deployed with CI/CD on AWS.');
    expect(s.has('Node.js')).toBe(true);
    expect(s.has('C#')).toBe(true);
    expect(s.has('CI/CD')).toBe(true);
    expect(s.has('AWS')).toBe(true);
  });

  it('does not fire on the ambiguous words that broke the naive version', () => {
    // "go" the verb, "R" the letter, "word" the noun — all common English.
    const s = detectSkills('We want someone ready to go, word to the wise, R&R matters.');
    expect(s.has('Go')).toBe(false);
    expect(s.has('Microsoft Word')).toBe(false);
  });

  it('matches Go only via golang, Word only via microsoft word', () => {
    expect(detectSkills('experience with golang').has('Go')).toBe(true);
    expect(detectSkills('advanced Microsoft Word').has('Microsoft Word')).toBe(true);
  });

  it('resolves aliases to the canonical name', () => {
    expect(detectSkills('deep knowledge of postgres').has('PostgreSQL')).toBe(true);
    expect(detectSkills('managing the sfdc org').has('Salesforce')).toBe(true);
  });

  it('respects word boundaries — no substring hits', () => {
    // "javascript" must not also register "java".
    const s = detectSkills('strong javascript background');
    expect(s.has('JavaScript')).toBe(true);
    expect(s.has('Java')).toBe(false);
  });

  it('is empty on empty input', () => {
    expect(detectSkills(null).size).toBe(0);
    expect(detectSkills('').size).toBe(0);
  });
});

describe('namedSkills', () => {
  it('prefers requirement labels when the posting has been read', () => {
    const named = namedSkills('a description mentioning python', ['Experience with Salesforce', 'SQL fluency']);
    expect(named.has('Salesforce')).toBe(true);
    expect(named.has('SQL')).toBe(true);
    // Description Python is ignored once requirements exist.
    expect(named.has('Python')).toBe(false);
  });

  it('falls back to the description when there are no requirements', () => {
    expect(namedSkills('we use python and react', null).has('Python')).toBe(true);
  });
});

describe('skillsCoverageScore', () => {
  const resume = 'Senior engineer. Python, SQL, AWS, Docker, Kubernetes, Terraform.';

  it('is the covered share, floored at 0.3', () => {
    // Posting names 4; résumé has 2 (Python, SQL). coverage 0.5 -> 0.3+0.35=0.65
    const named = new Set(['Python', 'SQL', 'Salesforce', 'NetSuite']);
    expect(skillsCoverageScore(named, resume)).toBeCloseTo(0.65, 5);
  });

  it('a full miss floors at 0.3, never zero', () => {
    expect(skillsCoverageScore(new Set(['Salesforce', 'NetSuite']), resume)).toBeCloseTo(0.3, 5);
  });

  it('a full match is 1.0', () => {
    expect(skillsCoverageScore(new Set(['Python', 'AWS']), resume)).toBeCloseTo(1.0, 5);
  });

  it('is neutral 0.5 when it cannot tell', () => {
    expect(skillsCoverageScore(new Set(), resume)).toBe(0.5); // posting named nothing
    expect(skillsCoverageScore(new Set(['Python']), null)).toBe(0.5); // no résumé text
  });

  it('does not reward a skill-stuffed résumé for skills the posting never asked', () => {
    // A résumé listing everything still only scores against the 1 named skill.
    const everything = 'python sql aws docker kubernetes terraform react salesforce netsuite figma';
    const named = new Set(['Nursing']);
    expect(skillsCoverageScore(named, everything)).toBeCloseTo(0.3, 5); // Nursing absent
  });
});
