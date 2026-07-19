import { DEFAULT_ENGINE_VERSION } from '@web-deploy/shared-types';
import { engineImage } from './engine-image.ts';
import { writeEntrypointLines } from './start-wrapper.ts';

/** Build Maven or Gradle-wrapper projects and copy one runnable JAR. */
export function javaDockerfile(version: string = DEFAULT_ENGINE_VERSION.java): string {
  return `FROM ${engineImage('java', version, 'build')} AS builder
WORKDIR /src
COPY . .
RUN if [ -f pom.xml ]; then \\
      mvn -B clean package -DskipTests; \\
      JAR=\$(find target -maxdepth 1 -name '*.jar' ! -name '*-sources.jar' | head -n1); \\
    elif [ -f gradlew ]; then \\
      chmod +x gradlew; \\
      ./gradlew bootJar -x test --no-daemon || ./gradlew build -x test --no-daemon; \\
      JAR=\$(find build/libs -maxdepth 1 -name '*.jar' ! -name '*-plain.jar' | head -n1); \\
    else \\
      echo '[java] Add pom.xml or a Gradle wrapper (gradlew).' && exit 1; \\
    fi; \\
    test -n "\$JAR" && cp "\$JAR" /tmp/app.jar

FROM ${engineImage('java', version, 'runtime')}
WORKDIR /app
COPY --from=builder /tmp/app.jar /app/app.jar

${writeEntrypointLines()}

ENV JAVA_OPTS="-XX:+UseContainerSupport -XX:MaxRAMPercentage=75.0"
ENV PORT=4000
EXPOSE 4000
CMD ["/usr/local/bin/entrypoint.sh", "sh", "-c", "exec java \$JAVA_OPTS -jar /app/app.jar"]
`;
}
