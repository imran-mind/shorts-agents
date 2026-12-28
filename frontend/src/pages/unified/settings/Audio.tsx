// E58 S58.5 (#245): your own voice. The recorder with its consent tick, listen, record again and delete is the one
// from today's Audio settings (E18); the videos are made in English and Hindi/Hinglish, so those are what you record in.
import { useAppState } from "../../../api/AppState.tsx";
import { Loading } from "../../../ui/states.tsx";
import { SimpleAudioSettings } from "../../profile/AudioSettings.tsx";

export function Audio() {
  const { state } = useAppState();
  if (!state) return <Loading />;
  return (
    <div id="u-audio">
      <p>Record once, about 30 seconds. After that, every new video speaks in your voice.</p>
      <SimpleAudioSettings p={state.profile} state={state} />
    </div>
  );
}
