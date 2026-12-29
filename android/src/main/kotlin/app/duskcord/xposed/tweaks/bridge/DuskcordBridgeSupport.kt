package app.duskcord.xposed.tweaks.bridge

import de.robv.android.xposed.XposedBridge.hookAllConstructors
import de.robv.android.xposed.XposedHelpers.getStaticObjectField
import app.duskcord.Logger
import app.duskcord.bridge.DuskcordBridge
import app.duskcord.logger
import app.duskcord.xposed.*
import app.duskcord.xposed.tweaks.bridge.DuskcordBridgeRegistry.dispatchScope
import app.duskcord.xposed.tweaks.bridge.DuskcordBridgeRegistry.jsCallableLock
import app.duskcord.xposed.tweaks.bridge.DuskcordBridgeRegistry.toNativeObject
import kotlinx.coroutines.*
import java.lang.ref.WeakReference
import java.lang.reflect.Method
import java.util.concurrent.ConcurrentHashMap

typealias MethodCallback = (args: List<Any?>) -> Any?
typealias AsyncMethodCallback = suspend (args: List<Any?>) -> Any?

/**
 * JS that runs without React Native: the engine that Duskcord brings to Discord's Phoenix client, which has no JS of
 * its own. Values go to it and come from it as plain Kotlin values, see `docs/phoenix.md`.
 */
internal interface PlainJS {
    /** Calls a function that the bundle registered under [module]. Returns right away, before JS ran it. */
    fun call(module: String, method: String, args: List<Any?>)
}

object DuskcordBridgeRegistry : DuskcordBridge {
    internal val log: Logger = logger("duskcordBridge")

    // Registered from the main thread, read from the React threads.
    private val methods: MutableMap<String, MethodCallback> = ConcurrentHashMap()
    private val asyncMethods: MutableMap<String, AsyncMethodCallback> = ConcurrentHashMap()

    /** Pending [callJSMethod] replies. Positional: guarded by [jsCallableLock]. */
    private val jsCallableReturnQueue = ArrayDeque<CompletableDeferred<Any?>>()
    private val jsCallableLock = Any()

    /** Executes async method handlers off the React native-modules thread. */
    private val dispatchScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @Volatile
    private var reactInstance: WeakReference<Any>? = null

    @Volatile
    private var reactInstanceCallFunctionOnModule: Method? = null

    /** Duskcord's own engine in Phoenix, while it runs. */
    @Volatile
    private var plainJS: PlainJS? = null

    /** True on a thread that works on a call of [plainJS], so its values stay plain. */
    private val plainCall = ThreadLocal<Boolean>()

    @Volatile
    private var argumentsMakeNativeObject: Method? = null

    @Volatile
    // @TODO: Can be null on <341202, once that passes stable, we can non-null assert at callsites
    private var argumentsInstance: Any? = null

    @Volatile
    private var readableMapToHashMap: Method? = null

    internal const val JS_CALLABLE_MODULE_NAME = "DuskcordBridge"

    /** React Native's own module for events from native code. Every React Native app registers it. */
    internal const val DEVICE_EVENT_MODULE_NAME = "RCTDeviceEventEmitter"
    internal const val NATIVE_CALL_DATA_KEY = "duskcord"
    internal const val NATIVE_METHOD_NAME_KEY = "method"
    internal const val NATIVE_METHOD_ARGS_KEY = "args"

    override val isReady: Boolean
        get() = (reactInstanceCallFunctionOnModule != null && reactInstance?.get() != null) || plainJS != null

    /** What runs JS now, to tell it from what ran before: React's instance, or Duskcord's own engine in Phoenix. */
    internal val currentJS: Any?
        get() = reactInstance?.get() ?: plainJS

    /** Duskcord's own engine started, or it stopped with null. Then nothing answers the calls that wait for it. */
    internal fun attachPlainJS(js: PlainJS?) {
        plainJS = js
        if (js != null) return
        val waiting = synchronized(jsCallableLock) { jsCallableReturnQueue.toList().also { jsCallableReturnQueue.clear() } }
        for (reply in waiting) reply.completeExceptionally(Error("Duskcord's JS engine stopped"))
    }

    override fun registerMethod(name: String, handler: MethodCallback) {
        if (methods.containsKey(name) || asyncMethods.containsKey(name))
            log.w("Bridge method already exists and will be overridden: $name")
        methods[name] = handler
    }

    override fun registerAsyncMethod(name: String, handler: AsyncMethodCallback) {
        if (methods.containsKey(name) || asyncMethods.containsKey(name))
            log.w("Bridge method already exists and will be overridden: $name")
        asyncMethods[name] = handler
    }

    override suspend fun callJSMethod(name: String, args: List<Any?>): Any? {
        val plain = plainJS
        if (plain != null && reactInstance?.get() == null) return callPlainJSMethod(plain, name, args)

        val callFn = reactInstanceCallFunctionOnModule
            ?: error("Bridge not ready; no captured method ReactInstance.callFunctionOnModule")
        val instance = reactInstance?.get()
            ?: error("Bridge not ready; no captured ReactInstance")

        val deferred = CompletableDeferred<Any?>()

        // Enqueue + invoke atomically.
        // Replies are matched positionally, so the JS-side call order must equal the queue order,
        // and a failed invoke must not leave an orphan deferred behind (that would cross-complete every later reply).
        synchronized(jsCallableLock) {
            jsCallableReturnQueue.addLast(deferred)
            try {
                // JS-side errors surface asynchronously on the CPP thread and are uncatchable here.
                // [args.toNativeObject()] can throw however, so we catch it and remove the deferred.
                callFn.invoke(instance, JS_CALLABLE_MODULE_NAME, name, args.toNativeObject())
            } catch (e: Throwable) {
                jsCallableReturnQueue.remove(deferred)
                throw e
            }
        }
        return deferred.await()
    }

    /** [callJSMethod] for [PlainJS]. The answer comes the same way, through `duskcord.__callableReturn`. */
    private suspend fun callPlainJSMethod(plain: PlainJS, name: String, args: List<Any?>): Any? {
        val deferred = CompletableDeferred<Any?>()
        synchronized(jsCallableLock) {
            jsCallableReturnQueue.addLast(deferred)
            try {
                plain.call(JS_CALLABLE_MODULE_NAME, name, args)
            } catch (e: Throwable) {
                jsCallableReturnQueue.remove(deferred)
                throw e
            }
        }
        return deferred.await()
    }

    /**
     * Sends a React Native device event to the JS of [instance]. Listeners get no arguments.
     *
     * One way: nothing waits for an answer, so the replies of [callJSMethod] stay in order
     * whatever becomes of that JS. Without a listener, nothing happens.
     *
     * @return Whether the event went out.
     */
    internal fun emitDeviceEvent(instance: Any, name: String): Boolean {
        if (instance is PlainJS) {
            instance.call(DEVICE_EVENT_MODULE_NAME, "emit", listOf(name))
            return true
        }
        val callFn = reactInstanceCallFunctionOnModule ?: return false
        callFn.invoke(instance, DEVICE_EVENT_MODULE_NAME, "emit", listOf(name).toNativeObject())
        return true
    }

    internal fun clearMethods() {
        methods.clear()
        asyncMethods.clear()
    }

    internal fun captureReactInstance(instance: Any) {
        reactInstance = WeakReference(instance)
    }

    internal fun setReflectiveMethods(
        callFunctionOnModule: Method,
        argumentsInstance: Any?,
        makeNativeObject: Method,
        toHashMap: Method,
    ) {
        reactInstanceCallFunctionOnModule = callFunctionOnModule
        DuskcordBridgeRegistry.argumentsInstance = argumentsInstance
        argumentsMakeNativeObject = makeNativeObject
        readableMapToHashMap = toHashMap
    }

    /**
     * Returns the wrapped `{result | error}` payload if [rawCallData] was for Duskcord bridge,
     * or `null` if it wasn't ours (should let the original method run).
     */
    @Suppress("UNCHECKED_CAST")
    internal fun tryDispatchNative(rawCallData: Any): Map<String, Any?>? {
        val hm = readableMapToHashMap?.invoke(rawCallData) as? HashMap<String, Any?> ?: return null
        val callData = hm[NATIVE_CALL_DATA_KEY] as? HashMap<String, Any?> ?: return null

        return try {
            val name = callData[NATIVE_METHOD_NAME_KEY] as? String
                ?: throw Error("Invalid native bridge call data")
            val handler = methods[name] ?: throw Error(
                if (name in asyncMethods) "Native bridge method is async-only: $name"
                else "Native bridge method not registered: $name"
            )
            val args = callData[NATIVE_METHOD_ARGS_KEY] as? List<Any?>
                ?: throw Error("Invalid native bridge args (expected List)")

            val result = handler(args).toNativeObject()
            mapOf("result" to result)
        } catch (e: Throwable) {
            mapOf("error" to e.stackTraceToString())
        }
    }

    /**
     * Async-capable dispatch for the promise-based bridge path.
     *
     * Returns `false` if [rawCallData] wasn't ours (should let the original method run).
     * Returns `true` when handled. [complete] receives the `{result | error}` payload synchronously
     * for [registerMethod] handlers (preserving their threading), or later from [dispatchScope] for [registerAsyncMethod] handlers.
     */
    @Suppress("UNCHECKED_CAST")
    internal fun tryDispatchNativeAsync(rawCallData: Any, complete: (Map<String, Any?>) -> Unit): Boolean {
        val hm = readableMapToHashMap?.invoke(rawCallData) as? HashMap<String, Any?> ?: return false
        val callData = hm[NATIVE_CALL_DATA_KEY] as? HashMap<String, Any?> ?: return false

        try {
            val name = callData[NATIVE_METHOD_NAME_KEY] as? String
                ?: throw Error("Invalid native bridge call data")
            val args = callData[NATIVE_METHOD_ARGS_KEY] as? List<Any?>
                ?: throw Error("Invalid native bridge args (expected List)")

            val asyncHandler = asyncMethods[name]
            if (asyncHandler != null) {
                dispatchScope.launch {
                    val response = try {
                        mapOf("result" to asyncHandler(args).toNativeObject())
                    } catch (e: Throwable) {
                        mapOf("error" to e.stackTraceToString())
                    }
                    try {
                        complete(response)
                    } catch (e: Throwable) {
                        log.e("Failed to deliver async bridge result for $name", e)
                    }
                }
            } else {
                val handler = methods[name] ?: throw Error("Native bridge method not registered: $name")
                complete(mapOf("result" to handler(args).toNativeObject()))
            }
        } catch (e: Throwable) {
            complete(mapOf("error" to e.stackTraceToString()))
        }
        return true
    }

    /**
     * A call from [PlainJS] that waits for its answer. Returns the `{result | error}` payload, as plain values.
     *
     * [args] hold what React Native gives the handlers: maps, lists, texts, booleans, and a Double for every number.
     */
    internal fun dispatchPlain(name: String, args: List<Any?>): Map<String, Any?> {
        val before = plainCall.get()
        plainCall.set(true)
        return try {
            val handler = methods[name] ?: throw Error(
                if (name in asyncMethods) "Native bridge method is async-only: $name"
                else "Native bridge method not registered: $name"
            )
            mapOf("result" to handler(args).takeUnless { it == Unit })
        } catch (e: Throwable) {
            mapOf("error" to e.stackTraceToString())
        } finally {
            plainCall.set(before)
        }
    }

    /**
     * A call from [PlainJS] that doesn't wait. [complete] gets the `{result | error}` payload: right away for
     * [registerMethod] handlers, or later from [dispatchScope] for [registerAsyncMethod] handlers.
     */
    internal fun dispatchPlainAsync(name: String, args: List<Any?>, complete: (Map<String, Any?>) -> Unit) {
        val asyncHandler = asyncMethods[name]
        if (asyncHandler == null) {
            complete(dispatchPlain(name, args))
            return
        }

        dispatchScope.launch(plainCall.asContextElement(true)) {
            val response = try {
                mapOf("result" to asyncHandler(args).takeUnless { it == Unit })
            } catch (e: Throwable) {
                mapOf("error" to e.stackTraceToString())
            }
            try {
                complete(response)
            } catch (e: Throwable) {
                log.e("Failed to deliver async bridge result for $name", e)
            }
        }
    }

    /**
     * Completes the next pending [CompletableDeferred] in the JS-callable return queue.
     * Used by the built-in `duskcord.__callableReturn` bridge method registered in [duskcordBridgeSupport].
     */
    internal fun completeNextJSCallable(result: Any?, error: Any?) {
        val deferred = synchronized(jsCallableLock) { jsCallableReturnQueue.removeFirstOrNull() } ?: return
        if (error != null) deferred.completeExceptionally(Error("JS returned error: $error"))
        else deferred.complete(result)
    }

    /**
     * Converts a value to React's native object graph.
     *
     * Without the host bridge there is nothing to convert to, so the value passes through. That only
     * happens off-device, since a bridge call cannot arrive before [setReflectiveMethods].
     *
     * A value for [PlainJS] passes through as well: React Native's objects need its native library, which Phoenix
     * doesn't load.
     */
    internal fun Any?.toNativeObject(): Any? {
        val value = if (this == Unit) null else this
        if (plainCall.get() == true || (plainJS != null && reactInstance?.get() == null)) return value
        val makeNativeObject = argumentsMakeNativeObject ?: return value
        return makeNativeObject.invoke(argumentsInstance, value)
    }
}


val duskcordBridgeSupport by tweak {
    DuskcordBridgeRegistry.clearMethods()

    val arguments = classLoader.loadClass("com.facebook.react.bridge.Arguments")
    val readableMap = classLoader.loadClass("com.facebook.react.bridge.ReadableMap")
    val promise = classLoader.loadClass("com.facebook.react.bridge.Promise")

    val promiseResolve = promise.method("resolve", Any::class.java)
    val makeNativeObject = arguments.method("makeNativeObject", Any::class.java)
    val toHashMap = readableMap.method("toHashMap")
    val reactInstanceClass = classLoader.loadClass("com.facebook.react.runtime.ReactInstance")
    val nativeArrayClass = classLoader.loadClass("com.facebook.react.bridge.NativeArray")
    val callFunctionOnModule = reactInstanceClass.method(
        "callFunctionOnModule",
        String::class.java,
        String::class.java,
        nativeArrayClass,
    )

    DuskcordBridgeRegistry.setReflectiveMethods(
        callFunctionOnModule,
        runCatching { getStaticObjectField(arguments, "INSTANCE") }.getOrNull(),
        makeNativeObject,
        toHashMap,
    )

    // JS -> native (sync)
    runCatching {
        classLoader.loadClass("com.horcrux.svg.RNSVGRenderableManager")
            .method("getBBox", Double::class.javaObjectType, readableMap)
            .hook {
                before {
                    val callData = args[1] ?: return@before
                    val response = DuskcordBridgeRegistry.tryDispatchNative(callData) ?: return@before
                    result = runCatching { response.toNativeObject() }.getOrNull()
                }
            }
    }.onFailure { log.w("RNSVGRenderableManager not available; getBBox bridge path disabled.") }

    // JS -> native (async)
    classLoader.loadClass("com.facebook.react.modules.blob.FileReaderModule")
        .method("readAsDataURL", readableMap, promise)
        .hook {
            before {
                val callData = args[0] ?: return@before
                val promiseObj = args[1]!!
                val handled = DuskcordBridgeRegistry.tryDispatchNativeAsync(callData) { response ->
                    promiseResolve.invoke(promiseObj, runCatching { response.toNativeObject() }.getOrNull())
                }
                if (handled) result = null
            }
        }

    // Native -> JS
    // Hook every constructor, since R8 renames or drops some of the parameter types.
    hookAllConstructors(
        reactInstanceClass,
        methodHook {
            after {
                log.i("Captured ReactInstance for DuskcordBridge")
                DuskcordBridgeRegistry.captureReactInstance(thisObject!!)
            }
        }.build(),
    )

    // Native -> JS return (async, `duskcord.__callableReturn`)
    DuskcordBridgeRegistry.registerMethod("duskcord.__callableReturn") { args ->
        @Suppress("UNCHECKED_CAST")
        val data = args.firstOrNull() as? Map<String, Any?> ?: emptyMap()
        DuskcordBridgeRegistry.completeNextJSCallable(
            result = data["result"],
            error = data["error"],
        )
        null
    }

    DuskcordBridgeRegistry.registerMethod("duskcord.info") {
        mapOf(
            "name" to DuskcordConstants.LOADER_NAME,
            "version" to DuskcordConstants.LOADER_VERSION,
        )
    }
}
