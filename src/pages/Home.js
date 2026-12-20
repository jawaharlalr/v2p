import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  UploadCloud,
  Calculator,
  Truck,
  Check,
  Cpu,
} from 'lucide-react';
import heroPrinterImg from '../assets/hero-printer.jpg';
import { useConfig } from '../context/ConfigContext';
import { formatCurrency } from '../utils/quotePricing';

const HOW_IT_WORKS = [
  {
    step: '01',
    title: 'Upload 3D Model',
    description:
      'Drop a .STL, .OBJ, or .3MF mesh file. Dimensions, weight of part, and print estimates are calculated automatically.',
    icon: UploadCloud,
  },
  {
    step: '02',
    title: 'Configure Part Specifications',
    description:
      'Choose Technology, Material & Color, Layer Height, Infill, and Scale while previewing your mesh in 3D.',
    icon: Calculator,
  },
  {
    step: '03',
    title: 'Track Production Status',
    description:
      'Follow every order from slicing and machine execution through caliper inspection and courier dispatch.',
    icon: Truck,
  },
];

export default function Home() {
  const { technologies, materials, pricing } = useConfig();

  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 sm:pt-8 lg:px-8">
      {/* Hero Section */}
      <section className="workshop-card rounded-xl p-6 sm:p-10 lg:p-12">
        <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7">
            <p className="mb-3 font-mono text-sm sm:text-base font-extrabold uppercase tracking-wider text-orange-600">
              Turning your vision into physical products.
            </p>
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl lg:text-[3.1rem] lg:leading-[1.1]">
              Precision 3D Printing for{' '}
              <span className="bg-gradient-to-r from-[#FC5E00] to-[#FD8300] bg-clip-text text-transparent">
                Prototypes &amp; Batch Parts
              </span>
            </h1>

            <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-600 sm:text-lg">
              Upload your CAD mesh, configure calibrated FDM prints in PLA, PETG, or TPU, inspect
              your model in 3D, and track production status step by step.
            </p>

            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Link to="/quote" className="btn-primary px-6 py-3 text-base">
                <span>Upload 3D Model &amp; Quote</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-200 pt-5 text-xs font-medium text-slate-600 sm:text-sm">
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-orange-600" />
                <span>Supports .STL, .OBJ &amp; .3MF</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-4 w-4 text-orange-600" />
                <span>Calibrated FDM Production (PLA, PETG, TPU)</span>
              </span>
            </div>
          </div>

          {/* Workshop Hero Image */}
          <div className="lg:col-span-5">
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
              <img
                src={heroPrinterImg}
                alt="Industrial desktop 3D printer fabricating an orange mechanical bracket prototype"
                className="aspect-[4/3] w-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Production Workflow */}
      <section className="mt-12 sm:mt-16">
        <div className="flex flex-col gap-2 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-orange-600">
              01 / Production Workflow
            </span>
            <h2 className="mt-1 text-2xl font-extrabold text-slate-900 sm:text-3xl">
              How Vision2Print Works
            </h2>
          </div>
          <p className="text-sm text-slate-600">
            Upload mesh geometry, lock specifications, and track shop-floor progress.
          </p>
        </div>

        <div className="mt-6 grid gap-5 md:grid-cols-3">
          {HOW_IT_WORKS.map(({ step, title, description, icon: Icon }) => (
            <div
              key={step}
              className="workshop-card rounded-xl p-6 transition-colors hover:border-slate-400"
            >
              <div className="flex items-center justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-zinc-100 text-orange-600 border border-slate-200">
                  <Icon className="h-5 w-5" />
                </div>
                <span className="font-mono text-lg font-bold text-slate-300">{step}</span>
              </div>
              <h3 className="mt-5 text-lg font-bold text-slate-900">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Technology We Use */}
      <section className="mt-12 sm:mt-16">
        <div className="flex flex-col gap-2 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-orange-600">
              02 / Technology
            </span>
            <h2 className="mt-1 text-2xl font-extrabold text-slate-900 sm:text-3xl">
              Technology We Use
            </h2>
          </div>
          <p className="text-sm text-slate-600">
            Calibrated extrusion hardware dedicated to repeatable functional parts.
          </p>
        </div>

        <div className="mt-6 space-y-5">
          {technologies.map((tech) => {
            const supported =
              Array.isArray(tech.supportedMaterials) && tech.supportedMaterials.length > 0
                ? tech.supportedMaterials
                : materials
                    .filter((m) => m.technology === tech.id || m.technology === tech.name)
                    .map((m) => m.name);

            return (
              <div
                key={tech.id || tech.name}
                className="workshop-card rounded-xl p-6 transition-colors hover:border-slate-400"
              >
                <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
                  <div className="lg:col-span-7">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-zinc-100 text-orange-600 border border-slate-200">
                        <Cpu className="h-5 w-5" />
                      </div>
                      <span className="rounded bg-slate-900 px-2.5 py-1 font-mono text-xs font-bold text-white">
                        {tech.name}
                      </span>
                      <h3 className="text-lg font-extrabold text-slate-900 sm:text-xl">
                        {tech.fullName}
                      </h3>
                    </div>

                    <p className="mt-3 text-sm leading-relaxed text-slate-600">
                      {tech.summary || tech.description}
                    </p>

                    {Array.isArray(tech.highlights) && tech.highlights.length > 0 && (
                      <ul className="mt-4 space-y-2 text-xs text-slate-700 sm:text-sm">
                        {tech.highlights.map((item) => (
                          <li key={item} className="flex items-start gap-2">
                            <Check className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-5">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Min Layer Height
                      </p>
                      <p className="mt-1 font-mono text-sm font-bold text-slate-900 tabular-nums">
                        {tech.minLayerHeight || '0.12 mm'}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Supported Materials
                      </p>
                      <p className="mt-1 font-mono text-sm font-bold text-slate-900">
                        {supported.length > 0 ? supported.join(', ') : '--'}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Materials Available */}
      <section className="mt-12 sm:mt-16">
        <div className="flex flex-col gap-2 border-b border-slate-200 pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-orange-600">
              03 / Materials
            </span>
            <h2 className="mt-1 text-2xl font-extrabold text-slate-900 sm:text-3xl">
              Materials Available
            </h2>
          </div>
          <p className="text-sm text-slate-600">
            Calibrated FDM filaments ready in multiple colors for quoting.
          </p>
        </div>

        <div className="mt-6 grid gap-5 md:grid-cols-3">
          {materials.map((mat) => {
            const liveRate = pricing?.materialCostPerGramInr?.[mat.id];
            let displayRate = 'Quote on slice';
            if (liveRate !== undefined && liveRate !== null) {
              displayRate = `${formatCurrency(liveRate)}/g`;
            } else if (mat.pricePerGram !== undefined && mat.pricePerGram !== null) {
              displayRate = `${formatCurrency(mat.pricePerGram)}/g`;
            }

            return (
              <div
                key={mat.id || mat.name}
                className="workshop-card flex flex-col justify-between rounded-xl p-5 transition-colors hover:border-slate-400"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-slate-500">
                      {mat.finish || mat.technology}
                    </span>
                    <span className="rounded bg-zinc-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 border border-slate-200">
                      {mat.badge || mat.technology}
                    </span>
                  </div>

                  <h3 className="mt-4 text-lg font-extrabold text-slate-900">{mat.name}</h3>
                  <p className="mt-0.5 text-xs font-medium text-slate-500">{mat.fullName}</p>
                  <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
                    {mat.tagline || mat.description}
                  </p>
                </div>

                <div className="mt-5 border-t border-slate-200 pt-4">
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>Rate</span>
                    <span className="font-mono font-bold text-emerald-700 tabular-nums">
                      {displayRate}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
