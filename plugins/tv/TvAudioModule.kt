import android.media.AudioManager
import android.view.InputDevice
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager

class TvAudioPackage : ReactPackage {
  @Suppress("OVERRIDE_DEPRECATION")
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
    listOf(TvAudioModule(reactContext), TvInputModule(reactContext))

  override fun createViewManagers(
    reactContext: ReactApplicationContext,
  ): List<ViewManager<in Nothing, in Nothing>> = emptyList()
}

class TvInputModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {
  override fun getName() = "TvInput"

  @ReactMethod
  fun hasPhysicalKeyboard(promise: Promise) {
    try {
      promise.resolve(InputDevice.getDeviceIds().any { id ->
        val device = InputDevice.getDevice(id)
        device != null && !device.isVirtual &&
          device.keyboardType == InputDevice.KEYBOARD_TYPE_ALPHABETIC
      })
    } catch (error: Exception) {
      promise.reject("E_TV_INPUT", "Cannot check for a hardware keyboard", error)
    }
  }
}

class TvAudioModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName() = "TvAudio"

  @ReactMethod
  fun getVolume(promise: Promise) = readOrAdjustVolume(promise)

  @ReactMethod
  fun adjustVolume(direction: Double, promise: Promise) {
    val adjustment = when (direction) {
      -1.0 -> AudioManager.ADJUST_LOWER
      1.0 -> AudioManager.ADJUST_RAISE
      else -> {
        promise.reject("E_TV_VOLUME_DIRECTION", "Volume direction must be -1 or 1")
        return
      }
    }
    readOrAdjustVolume(promise, adjustment)
  }

  private fun readOrAdjustVolume(promise: Promise, adjustment: Int? = null) {
    try {
      val audio = reactApplicationContext.getSystemService(AudioManager::class.java)
      if (audio == null) {
        promise.reject("E_TV_VOLUME_UNAVAILABLE", "Android audio service is unavailable")
        return
      }

      val stream = AudioManager.STREAM_MUSIC
      val fixed = audio.isVolumeFixed
      if (adjustment != null && !fixed) {
        audio.adjustStreamVolume(stream, adjustment, AudioManager.FLAG_SHOW_UI)
      }
      val result = Arguments.createMap().apply {
        putInt("volume", audio.getStreamVolume(stream))
        putInt("max", audio.getStreamMaxVolume(stream))
        putBoolean("fixed", fixed)
      }
      promise.resolve(result)
    } catch (error: Exception) {
      promise.reject("E_TV_VOLUME", "Unable to access Android media volume", error)
    }
  }
}
