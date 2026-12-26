//! nsh-save: saves a text as a file where the user chooses, as NSH's own save dialog is for desktops only.
//!
//! On Android the system's "save as" dialog (`ACTION_CREATE_DOCUMENT`) makes the file, in a folder of the phone or in
//! an app such as Google Drive, and the text goes to that one file. It needs no permission. Elsewhere saving fails.

use nsh_core::prelude::*;

#[native_module("nsh-save")]
fn native(registry: &mut Registry) {
    registry.module::<SaveFile>();
}

/// The system's dialog to save a file (Android).
#[module]
pub struct SaveFile;

#[module]
impl SaveFile {
    /// Asks where to save `text`, with `name` filled in, and saves it there; `false` when the user cancels. `mime` is its
    /// media type, such as "application/json". Rejects when it could not be written, and then leaves no file behind.
    pub async fn save(name: String, mime: String, text: String) -> Result<bool, String> {
        platform::save(name, mime, text).await
    }
}

#[cfg(target_os = "android")]
mod platform {
    use std::pin::Pin;

    use nsh::{
        activity,
        jni::{
            self, JNIEnv,
            objects::{GlobalRef, JObject, JValue},
        },
    };
    use nsh_core::prelude::blocking;

    type Answer = Pin<Box<dyn Future<Output = Result<activity::ActivityResult, activity::ActivityError>> + Send>>;

    pub async fn save(name: String, mime: String, text: String) -> Result<bool, String> {
        let asked = nsh::with_env(|env| {
            let intent = create_document(env, &name, &mime)?;
            // Boxed: its own type borrows `env`, although the answer does not need it.
            let answer: Answer = Box::pin(activity::start_for_result(env, &intent));
            Ok(answer)
        })
        .map_err(|e| e.to_string())?;
        let answer = asked.await.map_err(|e| e.to_string())?;
        let Some(data) = answer.data.filter(|_| answer.code == activity::RESULT_OK) else { return Ok(false) };
        // The file can be in the cloud: not on the UI's thread.
        blocking(move || write(&data, text.as_bytes())).await.map_err(|e| e.to_string())?
    }

    fn create_document<'l>(env: &mut JNIEnv<'l>, name: &str, mime: &str) -> jni::errors::Result<JObject<'l>> {
        let action = env.new_string("android.intent.action.CREATE_DOCUMENT")?;
        let intent = env.new_object("android/content/Intent", "(Ljava/lang/String;)V", &[JValue::Object(&action)])?;
        let one = "(Ljava/lang/String;)Landroid/content/Intent;";
        let openable = env.new_string("android.intent.category.OPENABLE")?;
        env.call_method(&intent, "addCategory", one, &[JValue::Object(&openable)])?;
        let mime = env.new_string(mime)?;
        env.call_method(&intent, "setType", one, &[JValue::Object(&mime)])?;
        let (title, name) = (env.new_string("android.intent.extra.TITLE")?, env.new_string(name)?);
        env.call_method(
            &intent,
            "putExtra",
            "(Ljava/lang/String;Ljava/lang/String;)Landroid/content/Intent;",
            &[JValue::Object(&title), JValue::Object(&name)],
        )?;
        Ok(intent)
    }

    /// Writes `bytes` to the file that the answer of the dialog names.
    fn write(data: &GlobalRef, bytes: &[u8]) -> Result<bool, String> {
        let written = nsh::with_env(|env| {
            let uri = env.call_method(data, "getData", "()Landroid/net/Uri;", &[])?.l()?;
            let resolver = resolver(env)?;
            // "wt": what a file that is replaced had after the new end goes too.
            let mode = env.new_string("wt")?;
            let stream = env
                .call_method(
                    &resolver,
                    "openOutputStream",
                    "(Landroid/net/Uri;Ljava/lang/String;)Ljava/io/OutputStream;",
                    &[JValue::Object(&uri), JValue::Object(&mode)],
                )?
                .l()?;
            for part in bytes.chunks(1 << 20) {
                let part = env.byte_array_from_slice(part)?;
                env.call_method(&stream, "write", "([B)V", &[JValue::Object(&part)])?;
                env.delete_local_ref(part)?;
            }
            env.call_method(&stream, "close", "()V", &[])?;
            Ok(true)
        });
        if written.is_err() {
            let _ = nsh::with_env(|env| delete(env, data));
        }
        written.map_err(|e| e.to_string())
    }

    /// The dialog has made the file already: half a file must not look like a whole one.
    fn delete(env: &mut JNIEnv<'_>, data: &GlobalRef) -> jni::errors::Result<bool> {
        let uri = env.call_method(data, "getData", "()Landroid/net/Uri;", &[])?.l()?;
        let resolver = resolver(env)?;
        env.call_static_method(
            "android/provider/DocumentsContract",
            "deleteDocument",
            "(Landroid/content/ContentResolver;Landroid/net/Uri;)Z",
            &[JValue::Object(&resolver), JValue::Object(&uri)],
        )?
        .z()
    }

    fn resolver<'l>(env: &mut JNIEnv<'l>) -> jni::errors::Result<JObject<'l>> {
        // SAFETY: a global reference NSH keeps for the life of the process.
        let app = unsafe { JObject::from_raw(ndk_context::android_context().context().cast()) };
        env.call_method(&app, "getContentResolver", "()Landroid/content/ContentResolver;", &[])?.l()
    }
}

#[cfg(not(target_os = "android"))]
mod platform {
    pub async fn save(_: String, _: String, _: String) -> Result<bool, String> {
        Err("unsupported on this platform".into())
    }
}
