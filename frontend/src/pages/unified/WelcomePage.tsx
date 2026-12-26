// E46 S46.3 (#164): two quick questions, once. Both answers go to My brand (the app settings).
import { useState } from "react";
import type { AppSettingsView } from "@contract";
import { post } from "../../api/client.ts";
import { go } from "../../app/router.ts";
import { Button } from "../../ui/Button.tsx";
import { Dropdown } from "../../ui/parts.tsx";
import { Load } from "../../ui/states.tsx";

function Questions({ view }: { view: AppSettingsView }) {
  const [topic, setTopic] = useState(view.settings.topics[0] ?? "");
  const [language, setLanguage] = useState(view.settings.postLanguage);
  const [failed, setFailed] = useState(false);
  const save = async (body: object) => {
    setFailed(false);
    try {
      await post("/api/app/settings", { ...body, welcomed: true });
      go("create");
    } catch {
      setFailed(true);
    }
  };
  return (
    <>
      <p>Then you make your first draft. You connect accounts and pick times after you see it.</p>
      <label className="udd">
        <span>What do you teach?</span>
        <input id="w-topic" maxLength={60} placeholder="guitar for adults, or interview coaching" value={topic} onChange={(e) => setTopic(e.target.value)} />
      </label>
      <Dropdown name="language" label="Write my posts in" value={language} options={view.languages.map((l) => ({ value: l.code, label: l.name }))} onChange={setLanguage} />
      <p className="small">We pick it from your browser. Change it any time.</p>
      <div className="urowset">
        <Button main id="w-make" disabled={!topic.trim()} action={() => save({ topics: [topic.trim()], postLanguage: language })}>
          Make my first draft
        </Button>
        <Button id="w-skip" action={() => save({})}>
          Skip for now
        </Button>
      </div>
      {failed && (
        <p className="small err" role="alert">
          Not saved. Try again.
        </p>
      )}
    </>
  );
}

export function WelcomePage() {
  return (
    <section className="page band" data-page="welcome" id="u-welcome">
      <h1>Two quick questions</h1>
      <Load<AppSettingsView> path={`/api/app/settings?lang=${encodeURIComponent(navigator.language)}`}>{(view) => <Questions view={view} />}</Load>
    </section>
  );
}
