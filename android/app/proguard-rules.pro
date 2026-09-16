# Keep kotlinx.serialization generated serializers for the API models.
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** { *** Companion; }
-keepclasseswithmembers class kotlinx.serialization.json.** { kotlinx.serialization.KSerializer serializer(...); }
-keep,includedescriptorclasses class net.ramadasnet.chapperone.**$$serializer { *; }
-keepclassmembers class net.ramadasnet.chapperone.** { *** Companion; }
-keepclasseswithmembers class net.ramadasnet.chapperone.** { kotlinx.serialization.KSerializer serializer(...); }

# OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**

# Keep the system components referenced from the manifest.
-keep class net.ramadasnet.chapperone.service.** { *; }
