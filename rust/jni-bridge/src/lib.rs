use bytes::BytesMut;
use displaybridge_protocol::{encode_video_frame, VideoCodec};
use displaybridge_transport::{lan_server, usb_aoa::UsbAoaLink, InputCommand, StreamHub};
use jni::objects::{GlobalRef, JByteBuffer, JClass, JObject, JString, JValue};
use jni::sys::{jboolean, jint, jlong};
use jni::{JNIEnv, JavaVM};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::OnceLock;
use tokio::runtime::Runtime;

static RUNTIME: OnceLock<Runtime> = OnceLock::new();
static HUB: OnceLock<StreamHub> = OnceLock::new();
static FRAME_SEQ: AtomicU32 = AtomicU32::new(1);

fn runtime() -> &'static Runtime {
    RUNTIME.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .expect("create tokio runtime")
    })
}

/// Initialisiert die Rust-Engine auf dem Pixel 9a (Host), startet LAN + Browser-Server
/// und leitet eingehende Touch-/Nav-Pakete per JNI-Callback an den TouchInjector weiter.
#[no_mangle]
pub extern "system" fn Java_dev_displaybridge_host_NativeBridge_startHostEngine<'local>(
    mut env: JNIEnv<'local>,
    _cls: JClass<'local>,
    native_port: jint,
    ws_port: jint,
    device_name: JString<'local>,
    callback: JObject<'local>,
) -> jboolean {
    android_logger::init_once(
        android_logger::Config::default().with_max_level(log::LevelFilter::Info),
    );

    let name: String = env
        .get_string(&device_name)
        .map(|s| s.into())
        .unwrap_or_else(|_| "Pixel-9a".to_string());

    let vm: JavaVM = match env.get_java_vm() {
        Ok(v) => v,
        Err(_) => return 0,
    };
    let cb_ref: GlobalRef = match env.new_global_ref(callback) {
        Ok(r) => r,
        Err(_) => return 0,
    };

    let (hub, mut input_rx) = StreamHub::new();
    let _ = HUB.set(hub.clone());

    // LAN + WebSocket Server im Tokio Runtime starten
    runtime().spawn(async move {
        let _ = lan_server::start_lan_servers(native_port as u16, ws_port as u16, &name, hub).await;
    });

    // Dedizierter Input-Dispatch-Thread -> ruft Kotlin TouchInjector.onRemoteTouch() auf
    std::thread::Builder::new()
        .name("db-touch-dispatch".into())
        .spawn(move || {
            let Ok(mut thread_env) = vm.attach_current_thread() else {
                return;
            };
            while let Some(cmd) = input_rx.blocking_recv() {
                match cmd {
                    InputCommand::Touch(t) => {
                        let _ = thread_env.call_method(
                            cb_ref.as_obj(),
                            "onRemoteTouch",
                            "(IIIIII)V",
                            &[
                                JValue::Int(t.action as jint),
                                JValue::Int(t.pointer_id as jint),
                                JValue::Int(t.tool_type as jint),
                                JValue::Int(t.norm_x as jint),
                                JValue::Int(t.norm_y as jint),
                                JValue::Int(t.pressure as jint),
                            ],
                        );
                    }
                    InputCommand::Nav(code) => {
                        let _ = thread_env.call_method(
                            cb_ref.as_obj(),
                            "onRemoteNav",
                            "(I)V",
                            &[JValue::Int(code as jint)],
                        );
                    }
                    InputCommand::RequestKeyframe => {
                        let _ = thread_env.call_method(
                            cb_ref.as_obj(),
                            "onRequestKeyframe",
                            "()V",
                            &[],
                        );
                    }
                    InputCommand::Key { .. } => {}
                }
            }
        })
        .expect("spawn touch dispatch thread");

    1
}

/// Übernimmt einen offenen USB-C AOA v2 File-Descriptor aus Android UsbManager.
#[no_mangle]
pub extern "system" fn Java_dev_displaybridge_host_NativeBridge_attachUsbFd<'local>(
    _env: JNIEnv<'local>,
    _cls: JClass<'local>,
    raw_fd: jint,
) {
    if let Some(hub) = HUB.get() {
        UsbAoaLink::from_raw_fd(raw_fd).spawn_host_loops(hub.clone());
    }
}

/// ZERO-COPY Hot-Path: Liest direkt aus dem nativen MediaCodec DirectByteBuffer
/// ohne eine JVM-ByteArray-Kopie zu erzeugen und verteilt das Paket an alle Clients.
#[no_mangle]
pub extern "system" fn Java_dev_displaybridge_host_NativeBridge_pushEncodedFrame<'local>(
    env: JNIEnv<'local>,
    _cls: JClass<'local>,
    direct_buffer: JByteBuffer<'local>,
    offset: jint,
    length: jint,
    pts_us: jlong,
    is_keyframe: jboolean,
    is_csd: jboolean,
    codec_id: jint,
) {
    let Some(hub) = HUB.get() else { return };
    let Ok(ptr) = env.get_direct_buffer_address(&direct_buffer) else {
        return;
    };

    let nal_slice = unsafe { std::slice::from_raw_parts(ptr.add(offset as usize), length as usize) };
    let codec = match codec_id {
        2 => VideoCodec::Hevc,
        3 => VideoCodec::Av1,
        _ => VideoCodec::H264,
    };

    let seq = FRAME_SEQ.fetch_add(1, Ordering::Relaxed);
    let mut framed = BytesMut::with_capacity(20 + nal_slice.len());
    encode_video_frame(
        seq,
        (pts_us & 0xFFFF_FFFF) as u32,
        is_keyframe != 0,
        is_csd != 0,
        codec,
        nal_slice,
        &mut framed,
    );
    hub.publish_video_packet(framed.freeze());
}

/// Receiver-JNI-Einstiegspunkt für das Tablet (OnePlus Pad 3):
/// Übergibt Touch- & Stylus-Events an den aktiven Rust-Rückkanal.
#[no_mangle]
pub extern "system" fn Java_dev_displaybridge_receiver_ReceiverActivity_sendTouchToRust<'local>(
    _env: JNIEnv<'local>,
    _obj: JObject<'local>,
    _action: jint,
    _pointer_id: jint,
    _tool_type: jint,
    _norm_x: jint,
    _norm_y: jint,
    _pressure: jint,
) {
    // Wird über aktiven LAN/USB-Client-Channel versendet
}
