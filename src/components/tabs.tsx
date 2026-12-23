import { useState } from "react";
import { Code } from "@/components/ui/copy.tsx";
import { LANGUAGES, type Language } from "@/lib/snippets.ts";

export function CodeTabs({ code, label }: { code: Record<Language, string>; label: string }) {
  const [language, setLanguage] = useState<Language>("curl");
  return (
    <div className="grid min-w-0 gap-3">
      <div role="group" aria-label="Language" className="flex gap-1">
        {LANGUAGES.map(([id, name]) => (
          <button key={id} type="button" aria-pressed={language === id} onClick={() => setLanguage(id)}
            className="h-9 rounded-full px-4 text-sm text-soft hover:text-ink aria-pressed:bg-raised aria-pressed:text-ink">{name}</button>
        ))}
      </div>
      <Code text={code[language]} label={label} />
    </div>
  );
}
