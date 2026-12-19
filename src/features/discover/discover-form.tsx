import { ArrowRight } from "lucide-react";
import { AUDIENCES, REGIONS } from "@/shared/catalogue";

type DiscoverFormProps = {
  industries: Array<{ name: string; slug: string }>;
  values: {
    audience?: string;
    free?: boolean;
    industry?: string;
    problem?: string;
    region?: string;
  };
};

/** A plain GET form: results have a link to share and work without scripts. */
export function DiscoverForm({ industries, values }: DiscoverFormProps) {
  const toOptions = (record: Record<string, string>) =>
    Object.entries(record).map(([slug, name]) => ({ name, slug }));

  return (
    <form action="/discover" className="mt-10 grid gap-4" role="search">
      <label className="block">
        <span className="field-label">The problem</span>
        <textarea
          className="field mt-2 min-h-28 text-lg"
          defaultValue={values.problem}
          maxLength={500}
          name="problem"
          placeholder="We miss calls while we are out on a job"
        />
      </label>
      <div className="grid gap-4 sm:grid-cols-3">
        <Select label="Industry" name="industry" options={industries} value={values.industry} />
        <Select
          label="Where you are"
          name="region"
          options={toOptions(REGIONS).filter(({ slug }) => slug !== "global")}
          value={values.region}
        />
        <Select label="For" name="audience" options={toOptions(AUDIENCES)} value={values.audience} />
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-4">
        <label className="flex min-h-10 items-center gap-3 text-[0.95rem]">
          <input className="h-5 w-5 accent-ink" defaultChecked={values.free} name="free" type="checkbox" value="1" />
          Only tools with a free plan
        </label>
        <button className="btn btn-primary btn-lg w-full sm:w-auto" type="submit">
          Find tools
          <ArrowRight aria-hidden="true" size={18} />
        </button>
      </div>
    </form>
  );
}

function Select({
  label,
  name,
  options,
  value
}: {
  label: string;
  name: string;
  options: Array<{ name: string; slug: string }>;
  value?: string;
}) {
  return (
    <label className="block">
      <span className="field-label">{label}</span>
      <select className="field mt-2" defaultValue={value ?? ""} name={name}>
        <option value="">Any</option>
        {options.map((option) => (
          <option key={option.slug} value={option.slug}>
            {option.name}
          </option>
        ))}
      </select>
    </label>
  );
}
