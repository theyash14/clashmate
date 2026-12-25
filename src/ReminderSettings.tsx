import { signal } from "nsh";
import { AppSettings } from "nsh/mobile";
import { BellOff, Clock, Hammer, Timer } from "nsh-icon-lucide";
import { Group, SettingRow, SwitchRow } from "./controls";
import { allowed, exactAllowed, openExactSettings, setOnTime, setSwitch, switches, type SwitchKey } from "./reminders";

/** What the app notifies about, for all timers: a part of the settings, and what the bell opens. */
export function ReminderSettings(props: { title?: string }) {
  const refused = signal(false);
  const set = async (key: SwitchKey, on: boolean) => refused.set(!(await setSwitch(key, on)));
  return (
    <Group title={props.title}>
      <SwitchRow
        icon={Timer}
        label="Timer finished"
        detail="For timers with a reminder turned on"
        checked={switches().timerFinished}
        onChange={(on) => void set("timer_finished", on)}
      />
      <SwitchRow
        icon={Hammer}
        label="Builder free"
        checked={switches().builderFree}
        onChange={(on) => void set("builder_free", on)}
      />
      <SwitchRow
        icon={Clock}
        label="On-time reminders"
        detail="When off, they can be a few minutes late, or up to an hour in battery saver"
        checked={switches().onTime}
        onChange={setOnTime}
      />
      <If when={!allowed() && (refused() || switches().timerFinished || switches().builderFree)}>
        <SettingRow
          icon={BellOff}
          title="Notifications are off"
          detail="Allow them in Android settings to get reminders"
          danger
          onPress={() => AppSettings.open()}
        />
      </If>
      <If when={switches().onTime && !exactAllowed()}>
        <SettingRow
          icon={Clock}
          title="Allow Alarms & reminders"
          detail="Needed for on-time reminders"
          onPress={openExactSettings}
        />
      </If>
    </Group>
  );
}
