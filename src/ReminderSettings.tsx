import { Bell, Clock, Hammer, Timer } from "nsh-icon-lucide";
import { allowed, allowNotifications, exactAllowed, openExactSettings, setSwitch, switches } from "./reminders";
import { Group, SettingRow, SwitchRow } from "./ui/Settings";

/**
 * What the app notifies about, for all timers: a part of the settings, and what the bell opens. What Android
 * has to allow shows only while it is missing; without notifications nothing else counts.
 */
export function ReminderSettings(props: { title?: string }) {
  return (
    <Group title={props.title}>
      <If when={!allowed()}>
        <SettingRow
          icon={Bell}
          title="Turn on notifications"
          detail="Reminders can’t arrive without them"
          onPress={() => void allowNotifications()}
        />
      </If>
      <SwitchRow
        icon={Timer}
        label="Timer finished"
        detail="For timers with a reminder turned on"
        checked={allowed() && switches().timerFinished}
        disabled={!allowed()}
        onChange={(on) => void setSwitch("timer_finished", on)}
      />
      <SwitchRow
        icon={Hammer}
        label="Builder free"
        checked={allowed() && switches().builderFree}
        disabled={!allowed()}
        onChange={(on) => void setSwitch("builder_free", on)}
      />
      <If when={allowed() && !exactAllowed()}>
        <SettingRow
          icon={Clock}
          title="Allow Alarms & reminders"
          detail="Reminders can be late without it"
          onPress={openExactSettings}
        />
      </If>
    </Group>
  );
}
