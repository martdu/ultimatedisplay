use bytes::{Bytes, BytesMut};
use jni::objects::{GlobalRef, JByteArray, JByteBuffer, JClass, JObject, JString, JValue};
use jni::sys::{jboolean, jint, jlong};
use jni::{JNIEnv, JavaVM};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tokio::runtime::Runtime;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;
use ultimatedisplay_protocol::{
    encode_display_config_packet, encode_jpeg_frame, encode_nav_packet, encode_touch_packet,
    encode_video_frame_with_prefix, ClientDisplayRequest, ToolType, TouchAction, TouchPacket,
    VideoCodec,
};
use ultimatedisplay_transport::{lan_client, lan_server, usb_aoa::UsbAoaLink, InputCommand, StreamHub};

static RUNTIME: OnceLock<Runtime> = OnceLock::new();
static HUB: OnceLock<StreamHub> = OnceLock::new();
static HOST_CALLBACK: OnceLock<Mutex<Option<GlobalRef>>> = OnceLock::new();
static FRAME_SEQ: AtomicU32 = AtomicU32::new(1);
static TOUCH_SEQ: AtomicU32 = AtomicU32::new(1);

static RECEIVER_TX: OnceLock<Mutex<Option<mpsc::UnboundedSender<Vec<u8>>>>> = OnceLock::new();
static RECEIVER_TASK: OnceLock<Mutex<Option<JoinHandle<()>>>> = OnceLock::new();

fn host_callback_slot() -> &'static Mutex<Option<GlobalRef>> {
    HOST_CALLBACK.get_or_init(|| Mutex::new(None))
}

fn runtime() -> &'static Runtime {
    RUNTIME.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .expect("create tokio runtime")
    })
}

fn receiver_tx_slot() -> &'static Mutex<Option<mpsc::UnboundedSender<Vec<u8>>>> {
    RECEIVER_TX.get_or_init(|| Mutex::new(None))
}

fn receiver_task_slot() -> &'static Mutex<Option<JoinHandle<()>>> {
    RECEIVER_TASK.get_or_init(|| Mutex::new(None))
}

// ============================================================================
// HOST (Smartphone / Pixel 9a)
// ============================================================================

#[no_mangle]
pub extern "system" fn Java_dev_ultimatedisplay_host_NativeBridge_startHostEngine<'local>(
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

    // Immer den aktiven HostStreamService-Callback aktualisieren (wichtig nach Stop/Neustart!)
    if let Ok(mut guard) = host_callback_slot().lock() {
        *guard = Some(cb_ref);
    }

    if let Some(existing_hub) = HUB.get() {
        existing_hub.emit_transport_status();
        return 1;
    }

    let (hub, mut input_rx) = StreamHub::new();
    let _ = HUB.set(hub.clone());

    runtime().spawn(async move {
        let _ = lan_server::start_lan_servers(native_port as u16, ws_port as u16, &name, hub).await;
    });

    std::thread::Builder::new()
        .name("db-touch-dispatch".into())
        .spawn(move || {
            let Ok(mut thread_env) = vm.attach_current_thread() else {
                return;
            };
            while let Some(cmd) = input_rx.blocking_recv() {
                let active_cb = host_callback_slot()
                    .lock()
                    .ok()
                    .and_then(|g| g.clone());
                let Some(cb_ref) = active_cb else {
                    continue;
                };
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
                    InputCommand::SetJpegMode(enabled) => {
                        let _ = thread_env.call_method(
                            cb_ref.as_obj(),
                            "onSetJpegMode",
                            "(Z)V",
                            &[JValue::Bool(if enabled { 1 } else { 0 })],
                        );
                    }
                    InputCommand::SetDisplayConfig(req) => {
                        let _ = thread_env.call_method(
                            cb_ref.as_obj(),
                            "onDisplayConfig",
                            "(IIIIII)V",
                            &[
                                JValue::Int(req.width as jint),
                                JValue::Int(req.height as jint),
                                JValue::Int(req.dpi as jint),
                                JValue::Int(req.fps as jint),
                                JValue::Int(req.quality as jint),
                                JValue::Int(req.bitrate_mbps as jint),
                            ],
                        );
                    }
                    InputCommand::TransportStatus { usb_active, lan_clients, web_clients } => {
                        let _ = thread_env.call_method(
                            cb_ref.as_obj(),
                            "onTransportStatus",
                            "(ZII)V",
                            &[
                                JValue::Bool(if usb_active { 1 } else { 0 }),
                                JValue::Int(lan_clients as jint),
                                JValue::Int(web_clients as jint),
                            ],
                        );
                    }
                    InputCommand::Key { .. } => {}
                }
                let _ = thread_env.exception_clear();
            }
        })
        .expect("spawn touch dispatch thread");

    1
}

#[no_mangle]
pub extern "system" fn Java_dev_ultimatedisplay_host_NativeBridge_attachUsbFd<'local>(
    _env: JNIEnv<'local>,
    _cls: JClass<'local>,
    raw_fd: jint,
) {
    if let Some(hub) = HUB.get() {
        UsbAoaLink::from_raw_fd(raw_fd).spawn_host_loops(hub.clone());
    }
}

#[no_mangle]
pub extern "system" fn Java_dev_ultimatedisplay_host_NativeBridge_pushEncodedFrame<'local>(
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

    let key = is_keyframe != 0;
    let csd = is_csd != 0;
    let seq = FRAME_SEQ.fetch_add(1, Ordering::Relaxed);
    let pts = (pts_us & 0xFFFF_FFFF) as u32;

    if csd {
        hub.store_raw_csd(Bytes::copy_from_slice(nal_slice));
        let mut framed = BytesMut::with_capacity(20 + nal_slice.len());
        encode_video_frame_with_prefix(seq, pts, false, true, codec, None, nal_slice, &mut framed);
        let frozen = framed.freeze();
        hub.store_framed_csd(frozen.clone());
        hub.publish_video_packet(frozen);
        return;
    }

    let cached_csd = if key { hub.get_raw_csd() } else { None };
    let prefix_ref = cached_csd.as_deref();
    let mut framed = BytesMut::with_capacity(20 + nal_slice.len() + prefix_ref.map_or(0, |p| p.len()));
    encode_video_frame_with_prefix(seq, pts, key, false, codec, prefix_ref, nal_slice, &mut framed);
    let frozen = framed.freeze();
    if key {
        hub.store_last_keyframe(frozen.clone());
    }
    hub.publish_video_packet(frozen);
}

#[no_mangle]
pub extern "system" fn Java_dev_ultimatedisplay_host_NativeBridge_pushJpegFrame<'local>(
    env: JNIEnv<'local>,
    _cls: JClass<'local>,
    jpeg_array: JByteArray<'local>,
    pts_us: jlong,
) {
    let Some(hub) = HUB.get() else { return };
    let Ok(bytes) = env.convert_byte_array(jpeg_array) else {
        return;
    };
    let seq = FRAME_SEQ.fetch_add(1, Ordering::Relaxed);
    let pts = (pts_us & 0xFFFF_FFFF) as u32;
    let mut framed = BytesMut::with_capacity(16 + bytes.len());
    encode_jpeg_frame(seq, pts, &bytes, &mut framed);
    let frozen = framed.freeze();
    hub.store_last_jpeg(frozen.clone());
    hub.publish_video_packet(frozen);
}

// ============================================================================
// RECEIVER (Tablet / OnePlus Pad 3)
// ============================================================================

#[no_mangle]
pub extern "system" fn Java_dev_ultimatedisplay_receiver_ReceiverNativeBridge_startLanClient<'local>(
    mut env: JNIEnv<'local>,
    _cls: JClass<'local>,
    host_ip: JString<'local>,
    port: jint,
    callback: JObject<'local>,
) -> jboolean {
    android_logger::init_once(
        android_logger::Config::default().with_max_level(log::LevelFilter::Info),
    );

    let host: String = match env.get_string(&host_ip) {
        Ok(s) => s.into(),
        Err(_) => return 0,
    };
    let addr = format!("{}:{}", host.trim(), port);

    let vm = Arc::new(match env.get_java_vm() {
        Ok(v) => v,
        Err(_) => return 0,
    });
    let cb_ref: GlobalRef = match env.new_global_ref(callback) {
        Ok(r) => r,
        Err(_) => return 0,
    };

    if let Ok(mut guard) = receiver_task_slot().lock() {
        if let Some(handle) = guard.take() {
            handle.abort();
        }
    }

    let (touch_tx, touch_rx) = mpsc::unbounded_channel();
    if let Ok(mut guard) = receiver_tx_slot().lock() {
        *guard = Some(touch_tx);
    }

    let handle = runtime().spawn(async move {
        let vm_cb = Arc::clone(&vm);
        let vm_jpg = Arc::clone(&vm);
        let cb_frame = cb_ref.clone();
        let cb_jpg = cb_ref.clone();
        let res = lan_client::connect_and_stream(
            &addr,
            touch_rx,
            move |pts_us, is_key, is_csd, nal| {
                if let Ok(mut thread_env) = vm_cb.attach_current_thread() {
                    if let Ok(jarr) = thread_env.byte_array_from_slice(nal) {
                        let obj: JObject = jarr.into();
                        let _ = thread_env.call_method(
                            cb_frame.as_obj(),
                            "onVideoFrame",
                            "([BIJZZ)V",
                            &[
                                JValue::Object(&obj),
                                JValue::Int(nal.len() as jint),
                                JValue::Long(pts_us as jlong),
                                JValue::Bool(if is_key { 1 } else { 0 }),
                                JValue::Bool(if is_csd { 1 } else { 0 }),
                            ],
                        );
                    }
                }
            },
            move |pts_us, jpg| {
                if let Ok(mut thread_env) = vm_jpg.attach_current_thread() {
                    if let Ok(jarr) = thread_env.byte_array_from_slice(jpg) {
                        let obj: JObject = jarr.into();
                        let _ = thread_env.call_method(
                            cb_jpg.as_obj(),
                            "onJpegFrame",
                            "([BIJ)V",
                            &[
                                JValue::Object(&obj),
                                JValue::Int(jpg.len() as jint),
                                JValue::Long(pts_us as jlong),
                            ],
                        );
                    }
                }
            },
        )
        .await;

        if let Ok(mut thread_env) = vm.attach_current_thread() {
            let reason = match res {
                Ok(_) => "Verbindung beendet".to_string(),
                Err(e) => format!("Verbindungsfehler: {}", e),
            };
            if let Ok(jmsg) = thread_env.new_string(reason) {
                let obj: JObject = jmsg.into();
                let _ = thread_env.call_method(
                    cb_ref.as_obj(),
                    "onDisconnected",
                    "(Ljava/lang/String;)V",
                    &[JValue::Object(&obj)],
                );
            }
        }
    });

    if let Ok(mut guard) = receiver_task_slot().lock() {
        *guard = Some(handle);
    }
    1
}

#[no_mangle]
pub extern "system" fn Java_dev_ultimatedisplay_receiver_ReceiverNativeBridge_stopReceiver<'local>(
    _env: JNIEnv<'local>,
    _cls: JClass<'local>,
) {
    if let Ok(mut guard) = receiver_task_slot().lock() {
        if let Some(handle) = guard.take() {
            handle.abort();
        }
    }
    if let Ok(mut guard) = receiver_tx_slot().lock() {
        *guard = None;
    }
}

#[no_mangle]
pub extern "system" fn Java_dev_ultimatedisplay_receiver_ReceiverNativeBridge_sendTouch<'local>(
    _env: JNIEnv<'local>,
    _cls: JClass<'local>,
    action: jint,
    pointer_id: jint,
    tool_type: jint,
    norm_x: jint,
    norm_y: jint,
    pressure: jint,
) {
    let tx_opt = receiver_tx_slot().lock().ok().and_then(|g| g.clone());
    let Some(tx) = tx_opt else { return };

    let act = match action {
        0 => TouchAction::Down,
        1 => TouchAction::Move,
        2 => TouchAction::Up,
        _ => TouchAction::Cancel,
    };
    let tool = match tool_type {
        2 => ToolType::Stylus,
        3 => ToolType::Mouse,
        _ => ToolType::Finger,
    };
    let seq = TOUCH_SEQ.fetch_add(1, Ordering::Relaxed);
    let pkt = encode_touch_packet(
        seq,
        0,
        TouchPacket {
            action: act,
            pointer_id: (pointer_id & 0xFF) as u8,
            tool_type: tool,
            pointer_count: 1,
            norm_x: norm_x.clamp(0, 65535) as u16,
            norm_y: norm_y.clamp(0, 65535) as u16,
            pressure: pressure.clamp(0, 65535) as u16,
            tilt: 0,
        },
    );
    let _ = tx.send(pkt);
}

#[no_mangle]
pub extern "system" fn Java_dev_ultimatedisplay_receiver_ReceiverNativeBridge_sendNav<'local>(
    _env: JNIEnv<'local>,
    _cls: JClass<'local>,
    nav_cmd: jint,
) {
    let tx_opt = receiver_tx_slot().lock().ok().and_then(|g| g.clone());
    let Some(tx) = tx_opt else { return };
    let seq = TOUCH_SEQ.fetch_add(1, Ordering::Relaxed);
    let _ = tx.send(encode_nav_packet(seq, 0, (nav_cmd & 0xFF) as u8));
}

#[no_mangle]
pub extern "system" fn Java_dev_ultimatedisplay_receiver_ReceiverNativeBridge_sendDisplayConfig<'local>(
    _env: JNIEnv<'local>,
    _cls: JClass<'local>,
    width: jint,
    height: jint,
    dpi: jint,
    fps: jint,
    quality: jint,
    bitrate_mbps: jint,
) {
    let tx_opt = receiver_tx_slot().lock().ok().and_then(|g| g.clone());
    let Some(tx) = tx_opt else { return };
    let seq = TOUCH_SEQ.fetch_add(1, Ordering::Relaxed);
    let pkt = encode_display_config_packet(
        seq,
        0,
        ClientDisplayRequest {
            width: width.clamp(800, 3840) as u16,
            height: height.clamp(600, 2400) as u16,
            dpi: dpi.clamp(120, 480) as u16,
            fps: fps.clamp(30, 120) as u16,
            quality: quality.clamp(40, 95) as u8,
            bitrate_mbps: bitrate_mbps.clamp(4, 50) as u8,
        },
    );
    let _ = tx.send(pkt);
}
