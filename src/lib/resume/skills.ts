/**
 * Keyword list for the heuristic (no-LLM) resume parser. Deliberately broad
 * across tech and non-tech roles since JobMatch isn't only for engineers.
 * Matching is case-insensitive on word boundaries (see heuristic.ts).
 */
export const KNOWN_SKILLS = [
  // languages
  'JavaScript', 'TypeScript', 'Python', 'Java', 'C++', 'C#', 'Go', 'Golang', 'Rust',
  'Ruby', 'PHP', 'Swift', 'Kotlin', 'Scala', 'SQL', 'HTML', 'CSS', 'R',
  // web / frameworks
  'React', 'Angular', 'Vue', 'Next.js', 'Node.js', 'Express', 'Django', 'Flask',
  'Spring', 'Rails', '.NET', 'GraphQL', 'REST', 'gRPC', 'Redux', 'Svelte',
  // infra / data
  'AWS', 'Azure', 'GCP', 'Docker', 'Kubernetes', 'Terraform', 'Ansible',
  'CI/CD', 'Jenkins', 'Git', 'Linux', 'Postgres', 'PostgreSQL', 'MySQL',
  'MongoDB', 'Redis', 'Kafka', 'Snowflake', 'Airflow', 'Spark', 'Hadoop',
  'Microservices', 'Elasticsearch',
  // data / ml
  'Machine Learning', 'Deep Learning', 'Data Science', 'TensorFlow', 'PyTorch',
  'Pandas', 'NumPy', 'scikit-learn', 'NLP', 'Computer Vision', 'LLM',
  // product / design / ops
  'Product Management', 'Project Management', 'Agile', 'Scrum', 'Kanban',
  'Figma', 'Sketch', 'Photoshop', 'UX Research', 'UI Design', 'A/B Testing',
  'SEO', 'SEM', 'Google Analytics', 'Salesforce', 'HubSpot', 'Excel',
  'Tableau', 'Power BI', 'Looker',
  // business / other professions
  'Accounting', 'Bookkeeping', 'Finance', 'Financial Modeling', 'Budgeting',
  'Marketing', 'Content Marketing', 'Copywriting', 'Sales', 'Negotiation',
  'Recruiting', 'HR', 'Onboarding', 'Payroll', 'Nursing', 'Patient Care',
  'Clinical Research', 'EMR', 'Legal Research', 'Compliance', 'Contract Law',
  'Litigation', 'Teaching', 'Curriculum Design', 'Customer Support',
  'Logistics', 'Supply Chain', 'Inventory Management', 'Manufacturing',
  'Quality Assurance', 'QA Testing', 'Public Speaking', 'Leadership',
  'Communication', 'Team Management',
] as const;

/** Common non-tech + tech industries for the onboarding UI and heuristic parser. */
export const COMMON_INDUSTRIES = [
  'Software', 'Healthcare', 'Finance', 'Education', 'Retail', 'Manufacturing',
  'Government', 'Nonprofit', 'Insurance', 'Real Estate', 'Telecommunications',
  'Energy', 'Automotive', 'Hospitality', 'Media & Entertainment', 'Legal',
  'Consulting', 'Biotechnology', 'Gaming', 'E-commerce',
] as const;
