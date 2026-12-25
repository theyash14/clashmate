//! nsh-alarms: scheduled local notifications for NSH apps.
//!
//! On Android, `Alarms.sync` stores the alarms and arms AlarmManager
//! through the Java half in `java/src` (`dev.clashmate.alarms.Alarms`).
//! The notification is posted by a manifest receiver, so it fires even when
//! the app is closed, and a boot receiver re-arms alarms after a reboot,
//! an app update or a clock change. Elsewhere every call reports
//! "unsupported".

use nsh_core::prelude::*;

#[native_module("nsh-alarms")]
fn native(registry: &mut Registry) {
    registry.module::<Alarms>();
}

/// Scheduled local notifications (Android).
#[module]
pub struct Alarms;

#[module]
impl Alarms {
    /// Makes `alarms`, a JSON array of `{id, at, title, body}` the only ones. `exact`: at their
    /// exact time, as long as `can_schedule_exact`. "" on success, else the error.
    pub fn sync(alarms: String, exact: bool) -> String {
        platform::sync(&alarms, exact).err().unwrap_or_default()
    }

    /// Takes the notification of alarm `id` away, if it shows.
    pub fn dismiss(id: u32) {
        platform::dismiss(id);
    }

    /// Whether notifications are allowed for the app.
    pub fn notifications_enabled() -> bool {
        platform::flag("notificationsEnabled").unwrap_or(false)
    }

    /// Whether exact alarms are allowed; Android 12 and later leave that to the user.
    pub fn can_schedule_exact() -> bool {
        platform::flag("canScheduleExact").unwrap_or(false)
    }

    /// Opens the app's page of Android's "Alarms & reminders" settings; whether there is one.
    pub fn open_exact_settings() -> bool {
        platform::flag("openExactSettings").unwrap_or(false)
    }
}

#[cfg(target_os = "android")]
mod platform {
    use jni::{
        JNIEnv, JavaVM,
        objects::{JClass, JObject, JString, JValue},
    };

    const CLASS: &str = "dev.clashmate.alarms.Alarms";

    /// Runs `f` with the JNI env, the app's `Alarms` class and the application
    /// context. The class comes from the app's class loader: a thread Rust
    /// started finds only system classes with `FindClass`.
    fn with<R>(
        f: impl for<'l> FnOnce(&mut JNIEnv<'l>, &JClass<'l>, &JObject<'l>) -> jni::errors::Result<R>,
    ) -> Result<R, String> {
        let context = ndk_context::android_context();
        // SAFETY: the VM lives as long as the process.
        let vm = unsafe { JavaVM::from_raw(context.vm().cast()) }.map_err(|e| e.to_string())?;
        let mut env = vm.attach_current_thread().map_err(|e| e.to_string())?;
        let result = env
            .with_local_frame(16, |env| -> jni::errors::Result<R> {
                // SAFETY: a global reference NSH keeps for the life of the process.
                let app = unsafe { JObject::from_raw(context.context().cast()) };
                let loader = env
                    .call_method(&app, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])?
                    .l()?;
                let name = env.new_string(CLASS)?;
                let class = env
                    .call_method(
                        &loader,
                        "loadClass",
                        "(Ljava/lang/String;)Ljava/lang/Class;",
                        &[JValue::Object(&name)],
                    )?
                    .l()?;
                let class = JClass::from(class);
                f(env, &class, &app)
            });
        if env.exception_check().unwrap_or(false) {
            let _ = env.exception_describe();
            let _ = env.exception_clear();
        }
        result.map_err(|e| e.to_string())
    }

    fn string_result(env: &mut JNIEnv<'_>, value: JObject<'_>) -> jni::errors::Result<String> {
        if value.is_null() {
            return Ok(String::new());
        }
        let s = JString::from(value);
        Ok(env.get_string(&s)?.into())
    }

    pub fn sync(alarms: &str, exact: bool) -> Result<(), String> {
        let err = with(|env, class, app| {
            let alarms = env.new_string(alarms)?;
            let r = env
                .call_static_method(
                    class,
                    "sync",
                    "(Landroid/content/Context;Ljava/lang/String;Z)Ljava/lang/String;",
                    &[JValue::Object(app), JValue::Object(&alarms), JValue::Bool(exact as u8)],
                )?
                .l()?;
            string_result(env, r)
        })?;
        if err.is_empty() { Ok(()) } else { Err(err) }
    }

    pub fn dismiss(id: u32) {
        let _ = with(|env, class, app| {
            env.call_static_method(class, "dismiss", "(Landroid/content/Context;I)V", &[JValue::Object(app), JValue::Int(id as i32)])?
                .v()
        });
    }

    pub fn flag(method: &str) -> Result<bool, String> {
        with(|env, class, app| {
            env.call_static_method(class, method, "(Landroid/content/Context;)Z", &[JValue::Object(app)])?
                .z()
        })
    }
}

#[cfg(not(target_os = "android"))]
mod platform {
    const UNSUPPORTED: &str = "unsupported on this platform";

    pub fn sync(_: &str, _: bool) -> Result<(), String> {
        Err(UNSUPPORTED.into())
    }
    pub fn dismiss(_: u32) {}
    pub fn flag(_: &str) -> Result<bool, String> {
        Err(UNSUPPORTED.into())
    }
}
