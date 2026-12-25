import { DetailedCourse } from './types';

export const microsoftFabricCourse: DetailedCourse = {
  slug: 'microsoft-fabric-data-engineer',
  title: 'Microsoft Fabric Data Engineer',
  rating: '4.7',
  level: 'Intermediate',
  duration: '14 Weeks',
  featureBadges: [
    'Expert-led Training',
    'Hands-on Practical Labs',
    'Career Transformation & Guidance',
    '24/7 Support',
  ],
  accent: 'cyan',
  iconType: 'microsoft-fabric',
  overviewParagraphs: [
    'Microsoft Fabric unifies data movement, data engineering, real-time analytics, data warehousing, and business intelligence on a single SaaS analytics platform powered by OneLake.',
    'This Microsoft Fabric Data Engineer program equips learners to design end-to-end Lakehouse and Data Warehouse architectures, build PySpark notebooks, orchestrate Data Factory pipelines, and deliver Direct Lake semantic models for Power BI.',
    'Through guided enterprise labs and real-world datasets, you will gain practical mastery aligned with modern Microsoft Fabric data engineering workflows.',
  ],
  highlightsTitle: 'Program Highlights:',
  highlights: [
    'Microsoft Fabric Workspace & OneLake Governance',
    'Medallion Lakehouse Architecture (Bronze, Silver, Gold)',
    'Data Factory Pipelines & Dataflows Gen2',
    'PySpark Notebooks & Delta Lake Optimization',
    'Synapse Data Warehouse & T-SQL Analytics',
    'Real-Time Intelligence with Eventstreams & KQL',
    'Power BI Direct Lake Mode & Semantic Models',
    'Git Integration & Deployment Pipelines (CI/CD)',
  ],
  targetAudience: [
    'Data Engineers & ETL Developers',
    'SQL & BI Professionals',
    'Azure Data Engineers',
    'Data Analysts transitioning to Data Engineering',
    'Graduates targeting Cloud Data roles',
  ],
  prerequisitesNote: 'Basic familiarity with SQL and relational data concepts is helpful; core Fabric and PySpark concepts are taught from the ground up.',
  methodologyPoints: [
    'Instructor-Led Live Training',
    'Practical Assignments',
    'Real-Time Case Studies',
    'Hands-on Tool Practice',
    'Weekly Assessments',
    'Mock Interviews',
  ],
  certificateText:
    'Students will receive: Course Completion Certificate accredited by YSM Infotech (ISO 9001:2015 Certified).',
  careerOpportunitiesTitle: 'Job Opportunities',
  careerRoles: [
    'Microsoft Fabric Data Engineer',
    'Azure Data Engineer',
    'Lakehouse Architect',
    'Analytics Engineer',
    'BI & Data Platform Developer',
  ],
  tools: [
    { name: 'Microsoft Fabric', category: 'Unified Analytics' },
    { name: 'OneLake & Delta Lake', category: 'Storage Layer' },
    { name: 'PySpark & T-SQL', category: 'Compute & Transformation' },
    { name: 'Data Factory & Dataflows Gen2', category: 'Ingestion & Orchestration' },
    { name: 'Power BI Direct Lake', category: 'Semantic Modeling & BI' },
  ],
  modules: [
    {
      number: '01',
      title: 'Microsoft Fabric & OneLake Foundations',
      topics: [
        {
          title: 'Platform Architecture',
          items: [
            'Workspaces, capacities, domains, and OneLake shortcuts',
            'Medallion Lakehouse design patterns (Bronze, Silver, Gold)',
            'Security, workspace roles, and data governance',
          ],
        },
      ],
    },
    {
      number: '02',
      title: 'Data Ingestion & Orchestration',
      topics: [
        {
          title: 'Data Factory & Dataflows Gen2',
          items: [
            'Building copy activities and parameterized pipelines',
            'Low-code transformations with Dataflows Gen2',
            'Incremental refresh, scheduling, and pipeline monitoring',
          ],
        },
      ],
    },
    {
      number: '03',
      title: 'Data Engineering with Spark & Delta Lake',
      topics: [
        {
          title: 'PySpark & Lakehouse Tables',
          items: [
            'DataFrames, Spark SQL, and Delta table ACID transactions',
            'V-Order optimization, partitioning, and Z-Ordering',
            'Handling schema evolution and incremental MERGE patterns',
          ],
        },
      ],
    },
    {
      number: '04',
      title: 'Data Warehousing, Real-Time & Direct Lake BI',
      topics: [
        {
          title: 'Warehouse & Power BI Integration',
          items: [
            'T-SQL Data Warehouse modeling and cross-database querying',
            'Eventstreams and KQL databases for real-time telemetry',
            'Direct Lake semantic models and Git deployment pipelines',
          ],
        },
      ],
    },
  ],
  projects: [
    {
      title: 'Enterprise Retail Medallion Lakehouse in OneLake',
      description:
        'Ingest multi-source transactional and clickstream data into OneLake, transform via PySpark into Gold Delta tables, and serve Direct Lake Power BI reports.',
      category: 'Data Engineering',
      tags: ['Microsoft Fabric', 'OneLake', 'PySpark'],
    },
    {
      title: 'Automated Supply Chain Warehouse & Real-Time Alerts',
      description:
        'Orchestrate Data Factory pipelines and Eventstreams to monitor inventory thresholds and publish live operational dashboards.',
      category: 'Real-Time Analytics',
      tags: ['Data Factory', 'KQL', 'Direct Lake'],
    },
  ],
  inquiryMessage:
    'Hi YSM Infotech, I would like to inquire about the Microsoft Fabric Data Engineer course curriculum and upcoming batch timings.',
  whatsappUrl:
    'https://wa.me/917997791456?text=Hi%20YSM%20Infotech%2C%20I%20would%20like%20to%20inquire%20about%20the%20Microsoft%20Fabric%20Data%20Engineer%20course.',
};
