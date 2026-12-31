'use client';

import React from 'react';

export interface TechLogoItem {
  id: string;
  name: string;
  hoverColor: string;
  renderIcon: () => React.ReactNode;
}

export const TECH_LOGOS: TechLogoItem[] = [
  // 1. Microsoft
  {
    id: 'microsoft',
    name: 'Microsoft',
    hoverColor: 'hover:text-[#00A4EF]',
    renderIcon: () => (
      <div className="grid grid-cols-2 gap-0.5 w-4 h-4 shrink-0" aria-hidden="true">
        <span className="bg-[#F25022] rounded-[1px]" />
        <span className="bg-[#7FBA00] rounded-[1px]" />
        <span className="bg-[#00A4EF] rounded-[1px]" />
        <span className="bg-[#FFB900] rounded-[1px]" />
      </div>
    ),
  },

  // 2. AWS
  {
    id: 'aws',
    name: 'AWS',
    hoverColor: 'hover:text-[#FF9900]',
    renderIcon: () => (
      <svg className="w-5 h-4 shrink-0 text-[#232F3E]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12.92 11.24c-.11-.08-.24-.13-.39-.13-.35 0-.58.26-.58.64 0 .37.21.61.57.61.16 0 .29-.05.4-.14v-1.02l-.01.04zm3.98-6.19c.17 0 .31.14.31.31v1.65c0 .17-.14.31-.31.31H7.1c-.17 0-.31-.14-.31-.31V5.36c0-.17.14-.31.31-.31h9.8zm-1.89 6.19c-.11-.08-.24-.13-.39-.13-.35 0-.58.26-.58.64 0 .37.21.61.57.61.16 0 .29-.05.4-.14v-1.02l-.01.04zM2.84 15.65c3.2 2.37 7.73 3.6 12.01 3.6 3.48 0 7.37-.87 10.36-2.61.32-.19.49-.6.37-.96-.13-.36-.48-.59-.86-.59-.12 0-.25.03-.36.09-2.73 1.57-6.27 2.35-9.48 2.35-3.89 0-8.01-1.12-10.9-3.26-.26-.19-.62-.18-.87.03-.25.21-.3.58-.11.87l-.16.48zm20.89-1.28c-.1-.13-.26-.21-.43-.21-.06 0-.13.01-.19.04-.64.3-1.63.46-2.39.46-.24 0-.46-.02-.67-.05l-.13-.02c-.22 0-.41.15-.46.37-.05.21.06.44.27.52.33.12.72.18 1.15.18.91 0 1.95-.2 2.72-.56.2-.1.3-.32.25-.53l-.12-.2z" fill="#FF9900" />
      </svg>
    ),
  },

  // 3. Google Cloud
  {
    id: 'google-cloud',
    name: 'Google Cloud',
    hoverColor: 'hover:text-[#4285F4]',
    renderIcon: () => (
      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96z" fill="#4285F4" fillOpacity="0.15" />
        <path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96z" stroke="#4285F4" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },

  // 4. Microsoft Azure
  {
    id: 'azure',
    name: 'Microsoft Azure',
    hoverColor: 'hover:text-[#0078D4]',
    renderIcon: () => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/logos/tools/azure.svg" alt="" aria-hidden="true" className="w-5 h-5 object-contain shrink-0" />
    ),
  },

  // 5. Python
  {
    id: 'python',
    name: 'Python',
    hoverColor: 'hover:text-[#3776AB]',
    renderIcon: () => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/logos/tools/python.svg" alt="" aria-hidden="true" className="w-5 h-5 object-contain shrink-0" />
    ),
  },

  // 6. Snowflake
  {
    id: 'snowflake',
    name: 'Snowflake',
    hoverColor: 'hover:text-[#29B5E8]',
    renderIcon: () => (
      <svg className="w-4 h-4 shrink-0 text-[#29B5E8]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
        <path d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M4.93 19.07l14.14-14.14" />
      </svg>
    ),
  },

  // 7. Databricks
  {
    id: 'databricks',
    name: 'Databricks',
    hoverColor: 'hover:text-[#FF3621]',
    renderIcon: () => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/images/program-logos/databricks.svg" alt="" aria-hidden="true" className="w-5 h-5 object-contain shrink-0" />
    ),
  },

  // 8. Microsoft Excel
  {
    id: 'excel',
    name: 'Microsoft Excel',
    hoverColor: 'hover:text-[#107C41]',
    renderIcon: () => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/logos/tools/excel.svg" alt="" aria-hidden="true" className="w-5 h-5 object-contain shrink-0" />
    ),
  },

  // 9. Power BI
  {
    id: 'power-bi',
    name: 'Power BI',
    hoverColor: 'hover:text-[#D97706]',
    renderIcon: () => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/logos/tools/powerbi.svg" alt="" aria-hidden="true" className="w-5 h-5 object-contain shrink-0" />
    ),
  },

  // 10. Tableau
  {
    id: 'tableau',
    name: 'Tableau',
    hoverColor: 'hover:text-[#E97627]',
    renderIcon: () => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/logos/tools/tableau.svg" alt="" aria-hidden="true" className="w-5 h-5 object-contain shrink-0" />
    ),
  },

  // 11. PostgreSQL
  {
    id: 'postgresql',
    name: 'PostgreSQL',
    hoverColor: 'hover:text-[#336791]',
    renderIcon: () => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/logos/tools/postgresql.svg" alt="" aria-hidden="true" className="w-5 h-5 object-contain shrink-0" />
    ),
  },

  // 12. MySQL
  {
    id: 'mysql',
    name: 'MySQL',
    hoverColor: 'hover:text-[#00758F]',
    renderIcon: () => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/logos/tools/mysql.svg" alt="" aria-hidden="true" className="w-5 h-5 object-contain shrink-0" />
    ),
  },

  // 13. OpenAI
  {
    id: 'openai',
    name: 'OpenAI',
    hoverColor: 'hover:text-[#10A37F]',
    renderIcon: () => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/logos/tools/openai.svg" alt="" aria-hidden="true" className="w-5 h-5 object-contain shrink-0" />
    ),
  },

  // 14. PyTorch
  {
    id: 'pytorch',
    name: 'PyTorch',
    hoverColor: 'hover:text-[#EE4C2C]',
    renderIcon: () => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/logos/tools/pytorch.svg" alt="" aria-hidden="true" className="w-5 h-5 object-contain shrink-0" />
    ),
  },

  // 15. TensorFlow
  {
    id: 'tensorflow',
    name: 'TensorFlow',
    hoverColor: 'hover:text-[#FF6F00]',
    renderIcon: () => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/logos/tools/tensorflow.svg" alt="" aria-hidden="true" className="w-5 h-5 object-contain shrink-0" />
    ),
  },

  // 16. Hugging Face
  {
    id: 'hugging-face',
    name: 'Hugging Face',
    hoverColor: 'hover:text-[#FFD21E]',
    renderIcon: () => (
      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9" fill="#FFD21E" fillOpacity="0.25" stroke="#EAB308" strokeWidth="1.8" />
        <circle cx="9" cy="10" r="1.5" fill="#854D0E" />
        <circle cx="15" cy="10" r="1.5" fill="#854D0E" />
        <path d="M8.5 14.5C9.5 16.5 14.5 16.5 15.5 14.5" stroke="#854D0E" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    ),
  },

  // 17. Docker
  {
    id: 'docker',
    name: 'Docker',
    hoverColor: 'hover:text-[#2496ED]',
    renderIcon: () => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/logos/tools/docker.svg" alt="" aria-hidden="true" className="w-5 h-5 object-contain shrink-0" />
    ),
  },

  // 18. Kubernetes
  {
    id: 'kubernetes',
    name: 'Kubernetes',
    hoverColor: 'hover:text-[#326CE5]',
    renderIcon: () => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/logos/tools/kubernetes.svg" alt="" aria-hidden="true" className="w-5 h-5 object-contain shrink-0" />
    ),
  },

  // 19. Terraform
  {
    id: 'terraform',
    name: 'Terraform',
    hoverColor: 'hover:text-[#844FBA]',
    renderIcon: () => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/logos/tools/terraform.svg" alt="" aria-hidden="true" className="w-5 h-5 object-contain shrink-0" />
    ),
  },

  // 20. TypeScript
  {
    id: 'typescript',
    name: 'TypeScript',
    hoverColor: 'hover:text-[#3178C6]',
    renderIcon: () => (
      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="4" fill="#3178C6" />
        <path d="M7 9H13M10 9V17" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
        <path d="M14 15C14.5 16 15.5 17 17 17C18.5 17 19.5 16 19.5 14.5C19.5 13 18.5 12.5 17 12C15.5 11.5 14.5 11 14.5 9.5C14.5 8 15.5 7 17 7C18.5 7 19.2 8 19.5 9" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
      </svg>
    ),
  },

  // 21. GitHub
  {
    id: 'github',
    name: 'GitHub',
    hoverColor: 'hover:text-[#062C3C]',
    renderIcon: () => (
      // eslint-disable-next-line @next/next/no-img-element
      <img src="/logos/tools/github.svg" alt="" aria-hidden="true" className="w-5 h-5 object-contain shrink-0" />
    ),
  },
];

export function TechMarquee() {
  return (
    <div
      className="relative w-full overflow-hidden select-none group py-3.5 sm:py-4 border-b border-white/15 bg-[#08465F]"
      aria-label="Industry-Relevant Technologies Marquee"
    >

      {/* Left Gradient Edge Mask */}
      <div
        className="pointer-events-none absolute left-0 top-0 bottom-0 w-10 sm:w-16 bg-gradient-to-r from-[#08465F] to-transparent z-10"
        aria-hidden="true"
      />

      {/* Right Gradient Edge Mask */}
      <div
        className="pointer-events-none absolute right-0 top-0 bottom-0 w-10 sm:w-16 bg-gradient-to-l from-[#08465F] to-transparent z-10"
        aria-hidden="true"
      />

      {/* Scrolling Track Container with Hover/Focus Pause & Reduced-Motion Support */}
      <div className="flex w-max animate-marquee-scroll motion-reduce:animate-none group-hover:[animation-play-state:paused] group-focus-within:[animation-play-state:paused]">
        {/* Sequence 1: Accessible to Screen Readers */}
        <div className="flex items-center gap-6 sm:gap-8 pr-6 sm:pr-8 shrink-0">
          {TECH_LOGOS.map((tech) => (
            <div
              key={`tech-1-${tech.id}`}
              className="flex items-center gap-2.5 pr-6 sm:pr-8 border-r border-white/12 group/item transition-colors duration-200"
              title={tech.name}
            >
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-white/95 p-1 shadow-2xs shrink-0">
                {tech.renderIcon()}
              </span>
              <span className="text-[13.5px] font-semibold tracking-tight text-white group-hover/item:text-[#22D3EE] transition-colors whitespace-nowrap">
                {tech.name}
              </span>
            </div>
          ))}
        </div>

        {/* Sequence 2: Identical Duplication for Seamless Infinite Looping (Hidden from Screen Readers) */}
        <div
          className="flex items-center gap-6 sm:gap-8 pr-6 sm:pr-8 shrink-0"
          aria-hidden="true"
        >
          {TECH_LOGOS.map((tech) => (
            <div
              key={`tech-2-${tech.id}`}
              className="flex items-center gap-2.5 pr-6 sm:pr-8 border-r border-white/12 group/item transition-colors duration-200"
              title={tech.name}
            >
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-white/95 p-1 shadow-2xs shrink-0">
                {tech.renderIcon()}
              </span>
              <span className="text-[13.5px] font-semibold tracking-tight text-white group-hover/item:text-[#22D3EE] transition-colors whitespace-nowrap">
                {tech.name}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

