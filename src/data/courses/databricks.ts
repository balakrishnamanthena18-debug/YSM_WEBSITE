import { DetailedCourse } from './types';

export const databricksCourse: DetailedCourse = {
  slug: 'databricks',
  title: 'Databricks',
  rating: '4.8',
  level: 'Intermediate',
  duration: '14 Weeks',
  featureBadges: [
    'Expert-led Training',
    'Hands-on Practical Labs',
    'Career Transformation & Guidance',
    '24/7 Support',
  ],
  accent: 'blue',
  iconType: 'databricks',
  overviewParagraphs: [
    'Databricks is the industry-leading Data Intelligence Platform built on Apache Spark and Delta Lake, enabling organizations to unify large-scale data engineering, SQL analytics, and production AI.',
    'This Databricks Data Engineering program teaches you how to build resilient Lakehouse pipelines using PySpark, Delta Live Tables, Unity Catalog governance, Databricks Workflows, and Databricks SQL.',
    'You will implement production-grade ETL/ELT architectures, optimize Spark jobs, and prepare for enterprise Lakehouse engineering roles.',
  ],
  highlightsTitle: 'Program Highlights:',
  highlights: [
    'Databricks Lakehouse Architecture & Workspace Administration',
    'Distributed Computing with Apache Spark & PySpark',
    'Delta Lake Internals, Time Travel & ACID Transactions',
    'Delta Live Tables (DLT) & Auto Loader Streaming',
    'Unity Catalog Governance, Lineage & Access Control',
    'Databricks Workflows, Jobs & CI/CD Asset Bundles',
    'Databricks SQL Warehouses & Query Optimization',
    'MLflow & Lakehouse AI Integration',
  ],
  targetAudience: [
    'Data Engineers & Big Data Developers',
    'Python & SQL Developers',
    'Cloud Data Architects',
    'Analytics Engineers scaling to Spark',
    'Graduates pursuing Enterprise Data Engineering',
  ],
  prerequisitesNote: 'Foundational knowledge of SQL and Python is helpful; Spark and Lakehouse internals are covered step by step.',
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
    'Databricks Data Engineer',
    'Spark & Lakehouse Engineer',
    'Senior ETL / ELT Developer',
    'Cloud Data Platform Engineer',
    'Analytics Platform Specialist',
  ],
  tools: [
    { name: 'Databricks Lakehouse', category: 'Data Platform' },
    { name: 'Apache Spark & PySpark', category: 'Distributed Compute' },
    { name: 'Delta Lake & DLT', category: 'Storage & Streaming' },
    { name: 'Unity Catalog', category: 'Data Governance' },
    { name: 'Databricks SQL & Workflows', category: 'Analytics & Orchestration' },
  ],
  modules: [
    {
      number: '01',
      title: 'Databricks Workspace & Spark Core',
      topics: [
        {
          title: 'Distributed Execution',
          items: [
            'Clusters, Photon engine, driver/executor architecture',
            'PySpark DataFrames, transformations, actions, and Catalyst optimizer',
            'Reading and writing Parquet, JSON, CSV, and Delta formats',
          ],
        },
      ],
    },
    {
      number: '02',
      title: 'Delta Lake & Medallion Architecture',
      topics: [
        {
          title: 'Reliable Lakehouse Storage',
          items: [
            'Transaction logs, ACID guarantees, and schema enforcement',
            'Time travel, MERGE INTO upserts, OPTIMIZE, and Liquid Clustering',
            'Bronze, Silver, and Gold layer design patterns',
          ],
        },
      ],
    },
    {
      number: '03',
      title: 'Structured Streaming & Delta Live Tables',
      topics: [
        {
          title: 'Incremental Data Pipelines',
          items: [
            'Cloud Files Auto Loader for incremental ingestion',
            'Declarative ETL with Delta Live Tables (DLT) and data quality expectations',
            'Databricks Workflows, job orchestration, and alerting',
          ],
        },
      ],
    },
    {
      number: '04',
      title: 'Unity Catalog, Databricks SQL & Production Ops',
      topics: [
        {
          title: 'Governance & Performance',
          items: [
            'Unity Catalog metastores, catalogs, fine-grained permissions, and lineage',
            'Databricks SQL warehouses, dashboards, and query profiling',
            'Databricks Asset Bundles (DABs) for CI/CD deployment',
          ],
        },
      ],
    },
  ],
  projects: [
    {
      title: 'Streaming E-Commerce Lakehouse with Auto Loader & DLT',
      description:
        'Build an incremental Bronze-Silver-Gold pipeline using Auto Loader and Delta Live Tables with automated data quality expectations and Unity Catalog governance.',
      category: 'Lakehouse Engineering',
      tags: ['Databricks', 'Delta Lake', 'PySpark'],
    },
    {
      title: 'High-Volume Financial Analytics on Databricks SQL',
      description:
        'Optimize multi-terabyte Delta tables using Liquid Clustering and serve executive KPI dashboards on Databricks SQL Warehouses.',
      category: 'SQL & Optimization',
      tags: ['Databricks SQL', 'Unity Catalog', 'Workflows'],
    },
  ],
  inquiryMessage:
    'Hi YSM Infotech, I would like to inquire about the Databricks course curriculum and upcoming batch timings.',
  whatsappUrl:
    'https://wa.me/917997791456?text=Hi%20YSM%20Infotech%2C%20I%20would%20like%20to%20inquire%20about%20the%20Databricks%20course.',
};
