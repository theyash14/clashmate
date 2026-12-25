//! nsh-widget: ClashMate's home screen widget.
//!
//! On Android, `Widget.update` keeps the plan of what to show in the app's own storage, and the Java half in `java/src`
//! (`dev.clashmate.widget`) draws the widget from it, also while the app is closed. It never goes online. Elsewhere
//! every call reports "unsupported" or nothing.

use nsh_core::prelude::*;

#[native_module("nsh-widget")]
fn native(registry: &mut Registry) {
    registry.module::<Widget>();
}

/// The home screen widget (Android).
#[module]
pub struct Widget;

#[module]
impl Widget {
    /// Keeps `plan`, the JSON of `Overview.widget` in clashmate-nsh-native, and draws every placed widget from it;
    /// "null" takes everything about the player away. `exact`: redraw at the exact end of a timer, where Android
    /// allows it. "" on success, else the error.
    pub fn update(plan: String, exact: bool) -> String {
        platform::update(&plan, exact).err().unwrap_or_default()
    }

    /// The paths of the plan's pictures that are not kept yet, as a JSON array.
    pub fn missing_art() -> String {
        platform::missing_art().ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "[]".into())
    }

    /// Keeps the picture of `path`, made small; whether it was one. `redraw` shows it.
    pub fn save_art(path: String, picture: Vec<u8>) -> bool {
        platform::save_art(&path, &picture).unwrap_or(false)
    }

    /// Draws every placed widget again.
    pub fn redraw() {
        let _ = platform::redraw();
    }

    /// Whether `token` is the one in the widget's own paste button. Each works once.
    pub fn take_paste(token: String) -> bool {
        platform::take_paste(&token).unwrap_or(false)
    }
}

#[cfg(target_os = "android")]
mod platform {
    use jni::{
        JNIEnv, JavaVM,
        objects::{JClass, JObject, JString, JValue},
    };

    const CLASS: &str = "dev.clashmate.widget.Widget";

    /// Runs `f` with the JNI env, the module's `Widget` class and the application context. The class comes from the
    /// app's class loader: a thread Rust started finds only system classes with `FindClass`.
    fn with<R>(f: impl for<'l> FnOnce(&mut JNIEnv<'l>, &JClass<'l>, &JObject<'l>) -> jni::errors::Result<R>) -> Result<R, String> {
        let context = ndk_context::android_context();
        // SAFETY: the VM lives as long as the process.
        let vm = unsafe { JavaVM::from_raw(context.vm().cast()) }.map_err(|e| e.to_string())?;
        let mut env = vm.attach_current_thread().map_err(|e| e.to_string())?;
        let result = env.with_local_frame(16, |env| -> jni::errors::Result<R> {
            // SAFETY: a global reference NSH keeps for the life of the process.
            let app = unsafe { JObject::from_raw(context.context().cast()) };
            let loader = env.call_method(&app, "getClassLoader", "()Ljava/lang/ClassLoader;", &[])?.l()?;
            let name = env.new_string(CLASS)?;
            let class = env
                .call_method(&loader, "loadClass", "(Ljava/lang/String;)Ljava/lang/Class;", &[JValue::Object(&name)])?
                .l()?;
            f(env, &JClass::from(class), &app)
        });
        if env.exception_check().unwrap_or(false) {
            let _ = env.exception_describe();
            let _ = env.exception_clear();
        }
        result.map_err(|e| e.to_string())
    }

    fn text(env: &mut JNIEnv<'_>, value: JObject<'_>) -> jni::errors::Result<String> {
        if value.is_null() {
            return Ok(String::new());
        }
        Ok(env.get_string(&JString::from(value))?.into())
    }

    pub fn update(plan: &str, exact: bool) -> Result<(), String> {
        let error = with(|env, class, app| {
            let plan = env.new_string(plan)?;
            let args = [JValue::Object(app), JValue::Object(&plan), JValue::Bool(exact as u8)];
            let r = env
                .call_static_method(class, "update", "(Landroid/content/Context;Ljava/lang/String;Z)Ljava/lang/String;", &args)?
                .l()?;
            text(env, r)
        })?;
        if error.is_empty() { Ok(()) } else { Err(error) }
    }

    pub fn missing_art() -> Result<String, String> {
        with(|env, class, app| {
            let r = env
                .call_static_method(class, "missingArt", "(Landroid/content/Context;)Ljava/lang/String;", &[JValue::Object(app)])?
                .l()?;
            text(env, r)
        })
    }

    pub fn save_art(path: &str, picture: &[u8]) -> Result<bool, String> {
        with(|env, class, app| {
            let path = env.new_string(path)?;
            let picture = env.byte_array_from_slice(picture)?;
            let args = [JValue::Object(app), JValue::Object(&path), JValue::Object(&picture)];
            env.call_static_method(class, "saveArt", "(Landroid/content/Context;Ljava/lang/String;[B)Z", &args)?.z()
        })
    }

    pub fn redraw() -> Result<(), String> {
        with(|env, class, app| env.call_static_method(class, "redraw", "(Landroid/content/Context;)V", &[JValue::Object(app)])?.v())
    }

    pub fn take_paste(token: &str) -> Result<bool, String> {
        with(|env, class, app| {
            let token = env.new_string(token)?;
            let args = [JValue::Object(app), JValue::Object(&token)];
            env.call_static_method(class, "takePaste", "(Landroid/content/Context;Ljava/lang/String;)Z", &args)?.z()
        })
    }
}

#[cfg(not(target_os = "android"))]
mod platform {
    const UNSUPPORTED: &str = "unsupported on this platform";

    pub fn update(_: &str, _: bool) -> Result<(), String> {
        Err(UNSUPPORTED.into())
    }
    pub fn missing_art() -> Result<String, String> {
        Err(UNSUPPORTED.into())
    }
    pub fn save_art(_: &str, _: &[u8]) -> Result<bool, String> {
        Err(UNSUPPORTED.into())
    }
    pub fn redraw() -> Result<(), String> {
        Err(UNSUPPORTED.into())
    }
    pub fn take_paste(_: &str) -> Result<bool, String> {
        Err(UNSUPPORTED.into())
    }
}
