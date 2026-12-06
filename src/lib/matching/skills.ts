/**
 * A skill vocabulary for scoring, and the logic that reads it.
 *
 * Deliberately concrete and falsifiable — tools, languages, platforms, named
 * methods. No soft skills ("communication", "leadership"): every resume claims
 * them, none can be checked, so they carry no signal (the posting reader drops
 * them for the same reason).
 *
 * The list was mined against ~6,000 live job descriptions (worker/_mine_skills,
 * a one-time script) and curated down to what actually appears. It is NOT
 * exhaustive: a skill outside it simply is not scored, never penalised. Grow it
 * when a job category is under-covered.
 *
 * `match` is the set of terms to search, not the display name, because the
 * mining surfaced dangerous collisions with ordinary English: bare "Go" matched
 * the word "go" in 18% of jobs, "R" the letter in 8%, "Word" the common word.
 * Those keep only a safe form (Go -> "golang"; Word -> "microsoft word") or are
 * dropped (bare "R", bare "C"). C++ and C# stay — they can't collide.
 */
export interface Skill {
  /** Display name, e.g. for a "you're missing: X" line later. */
  name: string;
  /** Lowercase terms to match, word-boundary. Excludes ambiguous forms. */
  match: string[];
}

export const SKILLS: Skill[] = [
  // languages
  { name: 'Python', match: ['python'] },
  { name: 'JavaScript', match: ['javascript'] },
  { name: 'TypeScript', match: ['typescript'] },
  { name: 'Java', match: ['java'] },
  { name: 'Go', match: ['golang'] },
  { name: 'Ruby', match: ['ruby', 'ruby on rails', 'rails'] },
  { name: 'PHP', match: ['php'] },
  { name: 'C#', match: ['c#', '.net', 'dotnet'] },
  { name: 'C++', match: ['c++'] },
  { name: 'Swift', match: ['swift'] },
  { name: 'Kotlin', match: ['kotlin'] },
  { name: 'Rust', match: ['rust'] },
  { name: 'Scala', match: ['scala'] },
  { name: 'SQL', match: ['sql'] },
  { name: 'Bash', match: ['bash', 'shell scripting'] },
  // web / frontend
  { name: 'React', match: ['react', 'react.js', 'reactjs'] },
  { name: 'Angular', match: ['angular'] },
  { name: 'Vue', match: ['vue', 'vue.js', 'vuejs'] },
  { name: 'Next.js', match: ['next.js', 'nextjs'] },
  { name: 'Node.js', match: ['node.js', 'nodejs'] },
  { name: 'HTML', match: ['html'] },
  { name: 'CSS', match: ['css'] },
  { name: 'Tailwind', match: ['tailwind'] },
  { name: 'Redux', match: ['redux'] },
  { name: 'GraphQL', match: ['graphql'] },
  { name: 'REST', match: ['rest api', 'restful', 'rest apis'] },
  { name: 'Django', match: ['django'] },
  { name: 'Flask', match: ['flask'] },
  { name: 'Spring', match: ['spring boot', 'spring framework'] },
  // data / ML
  { name: 'Pandas', match: ['pandas'] },
  { name: 'NumPy', match: ['numpy'] },
  { name: 'TensorFlow', match: ['tensorflow'] },
  { name: 'PyTorch', match: ['pytorch'] },
  { name: 'scikit-learn', match: ['scikit-learn', 'sklearn'] },
  { name: 'Spark', match: ['apache spark', 'pyspark'] },
  { name: 'Hadoop', match: ['hadoop'] },
  { name: 'Databricks', match: ['databricks'] },
  { name: 'Snowflake', match: ['snowflake'] },
  { name: 'dbt', match: ['dbt'] },
  { name: 'Airflow', match: ['airflow'] },
  { name: 'Kafka', match: ['kafka'] },
  { name: 'Tableau', match: ['tableau'] },
  { name: 'Power BI', match: ['power bi', 'powerbi'] },
  { name: 'Looker', match: ['looker'] },
  { name: 'Machine Learning', match: ['machine learning'] },
  { name: 'Deep Learning', match: ['deep learning'] },
  { name: 'NLP', match: ['natural language processing', 'nlp'] },
  { name: 'Computer Vision', match: ['computer vision'] },
  { name: 'Data Analysis', match: ['data analysis', 'data analytics'] },
  { name: 'Data Science', match: ['data science'] },
  { name: 'Statistics', match: ['statistical analysis', 'statistics'] },
  { name: 'A/B Testing', match: ['a/b testing', 'ab testing'] },
  { name: 'ETL', match: ['etl'] },
  { name: 'Data Modeling', match: ['data modeling', 'data modelling'] },
  { name: 'Data Visualization', match: ['data visualization', 'data visualisation'] },
  // cloud / infra
  { name: 'AWS', match: ['aws', 'amazon web services'] },
  { name: 'Azure', match: ['azure'] },
  { name: 'GCP', match: ['gcp', 'google cloud'] },
  { name: 'Docker', match: ['docker'] },
  { name: 'Kubernetes', match: ['kubernetes', 'k8s'] },
  { name: 'Terraform', match: ['terraform'] },
  { name: 'CI/CD', match: ['ci/cd', 'ci cd'] },
  { name: 'Jenkins', match: ['jenkins'] },
  { name: 'Git', match: ['git'] },
  { name: 'GitHub', match: ['github'] },
  { name: 'GitLab', match: ['gitlab'] },
  { name: 'Linux', match: ['linux'] },
  { name: 'Redis', match: ['redis'] },
  { name: 'PostgreSQL', match: ['postgresql', 'postgres', 'psql'] },
  { name: 'MySQL', match: ['mysql'] },
  { name: 'MongoDB', match: ['mongodb', 'mongo'] },
  { name: 'Elasticsearch', match: ['elasticsearch'] },
  { name: 'DevOps', match: ['devops'] },
  { name: 'Microservices', match: ['microservices'] },
  { name: 'System Design', match: ['system design'] },
  { name: 'Distributed Systems', match: ['distributed systems'] },
  { name: 'Algorithms', match: ['algorithms'] },
  { name: 'Security', match: ['cybersecurity', 'information security', 'infosec'] },
  { name: 'Compliance', match: ['compliance'] },
  { name: 'SOC 2', match: ['soc 2', 'soc2'] },
  { name: 'HIPAA', match: ['hipaa'] },
  // finance / accounting
  { name: 'Excel', match: ['excel'] },
  { name: 'Financial Modeling', match: ['financial modeling', 'financial modelling'] },
  { name: 'FP&A', match: ['fp&a', 'fpa'] },
  { name: 'GAAP', match: ['gaap'] },
  { name: 'QuickBooks', match: ['quickbooks'] },
  { name: 'NetSuite', match: ['netsuite'] },
  { name: 'SAP', match: ['sap'] },
  { name: 'Workday', match: ['workday'] },
  { name: 'ERP', match: ['erp'] },
  { name: 'Forecasting', match: ['forecasting'] },
  { name: 'Budgeting', match: ['budgeting'] },
  { name: 'Variance Analysis', match: ['variance analysis'] },
  { name: 'Financial Analysis', match: ['financial analysis'] },
  { name: 'Financial Reporting', match: ['financial reporting'] },
  { name: 'Accounting', match: ['accounting'] },
  { name: 'Auditing', match: ['auditing'] },
  { name: 'Accounts Payable', match: ['accounts payable'] },
  { name: 'Accounts Receivable', match: ['accounts receivable'] },
  { name: 'Payroll', match: ['payroll'] },
  { name: 'Tax', match: ['taxation', 'tax preparation', 'tax compliance'] },
  // sales / marketing
  { name: 'Salesforce', match: ['salesforce', 'sfdc'] },
  { name: 'HubSpot', match: ['hubspot'] },
  { name: 'SEO', match: ['seo'] },
  { name: 'SEM', match: ['sem', 'paid search'] },
  { name: 'Google Analytics', match: ['google analytics', 'ga4'] },
  { name: 'Google Ads', match: ['google ads', 'google adwords'] },
  { name: 'Marketo', match: ['marketo'] },
  { name: 'CRM', match: ['crm'] },
  { name: 'Content Marketing', match: ['content marketing'] },
  { name: 'Email Marketing', match: ['email marketing'] },
  { name: 'Social Media Marketing', match: ['social media marketing'] },
  { name: 'Lead Generation', match: ['lead generation', 'lead gen'] },
  { name: 'Account Management', match: ['account management'] },
  { name: 'Pipeline Management', match: ['pipeline management'] },
  { name: 'Demand Generation', match: ['demand generation', 'demand gen'] },
  { name: 'Copywriting', match: ['copywriting'] },
  { name: 'Brand Management', match: ['brand management'] },
  // ops / PM
  { name: 'Agile', match: ['agile'] },
  { name: 'Scrum', match: ['scrum'] },
  { name: 'Jira', match: ['jira'] },
  { name: 'Kanban', match: ['kanban'] },
  { name: 'Project Management', match: ['project management'] },
  { name: 'Program Management', match: ['program management'] },
  { name: 'Six Sigma', match: ['six sigma'] },
  { name: 'Lean', match: ['lean manufacturing', 'lean methodology'] },
  { name: 'Supply Chain', match: ['supply chain'] },
  { name: 'Logistics', match: ['logistics'] },
  { name: 'Procurement', match: ['procurement'] },
  { name: 'Inventory Management', match: ['inventory management'] },
  { name: 'Confluence', match: ['confluence'] },
  { name: 'Asana', match: ['asana'] },
  { name: 'Process Improvement', match: ['process improvement'] },
  { name: 'Continuous Improvement', match: ['continuous improvement'] },
  // design / product
  { name: 'Figma', match: ['figma'] },
  { name: 'Sketch', match: ['sketch'] },
  { name: 'Photoshop', match: ['photoshop'] },
  { name: 'Illustrator', match: ['illustrator'] },
  { name: 'InDesign', match: ['indesign'] },
  { name: 'UX', match: ['user experience', 'ux design'] },
  { name: 'UI', match: ['user interface', 'ui design'] },
  { name: 'Wireframing', match: ['wireframing'] },
  { name: 'Prototyping', match: ['prototyping'] },
  { name: 'Design Systems', match: ['design systems'] },
  { name: 'Product Management', match: ['product management'] },
  { name: 'User Research', match: ['user research'] },
  { name: 'Roadmapping', match: ['roadmapping', 'product roadmap'] },
  { name: 'Stakeholder Management', match: ['stakeholder management'] },
  // office / support / platforms
  { name: 'Microsoft Word', match: ['microsoft word', 'ms word'] },
  { name: 'PowerPoint', match: ['powerpoint'] },
  { name: 'Microsoft Office', match: ['microsoft office', 'ms office'] },
  { name: 'Google Sheets', match: ['google sheets'] },
  { name: 'VBA', match: ['vba'] },
  { name: 'Slack', match: ['slack'] },
  { name: 'Zendesk', match: ['zendesk'] },
  { name: 'Intercom', match: ['intercom'] },
  { name: 'ServiceNow', match: ['servicenow'] },
  { name: 'Shopify', match: ['shopify'] },
  { name: 'WordPress', match: ['wordpress'] },
  { name: 'Webflow', match: ['webflow'] },
  // QA / testing
  { name: 'Quality Assurance', match: ['quality assurance', ' qa '] },
  { name: 'Quality Control', match: ['quality control'] },
  { name: 'Unit Testing', match: ['unit testing'] },
  { name: 'Selenium', match: ['selenium'] },
  { name: 'Cypress', match: ['cypress'] },
  { name: 'Jest', match: ['jest'] },
  { name: 'Playwright', match: ['playwright'] },
  // domain tools
  { name: 'CAD', match: ['autocad', 'solidworks', 'cad software'] },
  { name: 'Manufacturing', match: ['manufacturing'] },
  { name: 'Nursing', match: ['nursing', 'registered nurse'] },
  { name: 'EMR', match: ['electronic medical records', 'electronic health records'] },
  { name: 'Clinical Research', match: ['clinical research'] },
  { name: 'Legal Research', match: ['legal research'] },
  { name: 'Litigation', match: ['litigation'] },
  { name: 'Recruiting', match: ['recruiting', 'talent acquisition'] },
  { name: 'Sourcing', match: ['candidate sourcing', 'talent sourcing'] },
];

/** Precompiled matchers. A term matches on word-ish boundaries that still allow
 *  the . # + / that live inside real skill tokens (node.js, c#, c++, ci/cd). */
const MATCHERS: { skill: Skill; res: RegExp[] }[] = SKILLS.map((skill) => ({
  skill,
  res: skill.match.map((term) => {
    const esc = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9+#])${esc}(?:$|[^a-z0-9+#])`, 'i');
  }),
}));

/** The skills the vocabulary can find in a block of text (a JD or a resume). */
export function detectSkills(text: string | null | undefined): Set<string> {
  const found = new Set<string>();
  if (!text) return found;
  // Pad so a term at the very start/end still sees a boundary.
  const hay = ` ${text.toLowerCase()} `;
  for (const { skill, res } of MATCHERS) {
    if (res.some((re) => re.test(hay))) found.add(skill.name);
  }
  return found;
}

/**
 * Skills the posting names — from its extracted requirements when it has been
 * read (the accurate path), else from its description via the vocabulary.
 * Requirement tool/domain labels are themselves run through the vocabulary, so
 * "experience with Salesforce" resolves to the Salesforce skill.
 */
export function namedSkills(
  description: string | null | undefined,
  requirementLabels: string[] | null,
): Set<string> {
  if (requirementLabels && requirementLabels.length > 0) {
    return detectSkills(requirementLabels.join(' \n '));
  }
  return detectSkills(description);
}

/**
 * The score: of the skills the posting names, the share the resume evidences.
 *
 * 0.3 floor so a complete miss is not zero — token phrasing differs, and a
 * genuine near-fit shouldn't crater. Neutral 0.5 when we can't tell: the
 * posting names no vocabulary skill, or there is no resume text to search.
 * Directional on purpose — measuring the posting's asks, not resume breadth,
 * is what stops a skill-stuffed resume from matching everything.
 */
export function skillsCoverageScore(
  named: Set<string>,
  resumeText: string | null | undefined,
): number {
  if (named.size === 0) return 0.5;
  if (!resumeText) return 0.5;
  const have = detectSkills(resumeText);
  let met = 0;
  for (const s of named) if (have.has(s)) met++;
  return 0.3 + 0.7 * (met / named.size);
}
