# Keep Gson serialized data models and enum constants intact under R8 minification.
-keepattributes Signature, *Annotation*
-keep class com.suganthan.messageforwarder.data.CapturedMessage { *; }
-keep class com.suganthan.messageforwarder.data.SenderRule { *; }
-keepclassmembers enum com.suganthan.messageforwarder.data.MessageStatus { *; }
-keepclassmembers enum com.suganthan.messageforwarder.data.MessageSource { *; }
-keep class com.google.gson.reflect.TypeToken { *; }
-keep class * extends com.google.gson.reflect.TypeToken
