# Keep kotlinx.serialization generated serializers for the API models.
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** { *** Companion; }
-keepclasseswithmembers class kotlinx.serialization.json.** { kotlinx.serialization.KSerializer serializer(...); }
-keep,includedescriptorclasses class net.ramadasnet.saidatela.**$$serializer { *; }
-keepclassmembers class net.ramadasnet.saidatela.** { *** Companion; }
-keepclasseswithmembers class net.ramadasnet.saidatela.** { kotlinx.serialization.KSerializer serializer(...); }

# OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**

# Keep the system components referenced from the manifest.
-keep class net.ramadasnet.saidatela.service.** { *; }
