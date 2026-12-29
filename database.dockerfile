# Generate the LDBC SNB dataset
FROM rubensworks/ldbc_snb_datagen:latest AS ldbc

RUN echo "ldbc.snb.datagen.generator.scaleFactor:snb.interactive.0.1" > params.ini && \
    echo "ldbc.snb.datagen.serializer.dynamicActivitySerializer:ldbc.snb.datagen.serializer.snb.turtle.TurtleDynamicActivitySerializer" >> params.ini && \
    echo "ldbc.snb.datagen.serializer.dynamicPersonSerializer:ldbc.snb.datagen.serializer.snb.turtle.TurtleDynamicPersonSerializer" >> params.ini && \
    echo "ldbc.snb.datagen.serializer.staticSerializer:ldbc.snb.datagen.serializer.snb.turtle.TurtleStaticSerializer" >> params.ini

RUN ./docker_run.sh


# Fragment the dataset into pods, using four different fragmentation strategies described by SGV
FROM node:26 AS builder

RUN npm install --global yarn@1.22.22

WORKDIR /usr/src/app

RUN git clone https://github.com/jitsedesmet/rdf-dataset-fragmenter.js.git . && \
    git checkout fdd62cbd1f88805b0ab84ef2197774748a73c986 && \
    yarn install --frozen-lockfile

ARG BASE_URL_REPLACE="http:\/\/localhost:3000"
# https:\/\/sgf.demo.jitsedesmet.be\/css
ARG BASE_ESCAPED_URL_REPLACE="http%3A%2F%2Flocalhost%3A3000"
# https%3A%2F%2Fsgf.demo.jitsedesmet.be%2Fcss
ARG BASE_CSS_FILE_LOCATION="http/localhost_3000/"
# https/sgf.demo.jitsedesmet.be/css/

RUN sed -i \
      -e "s/http:\/\/localhost:3000/$BASE_URL_REPLACE/g" \
      -e "s/http%3A%2F%2Flocalhost%3A3000/$BASE_ESCAPED_URL_REPLACE/g" \
      fragmenter-config-pod.json sgv-posts-*.ttl

COPY --from=ldbc /opt/ldbc_snb_datagen/out out-snb/

RUN node bin/runner.js fragmenter-config-pod.json

RUN cd out-fragments/${BASE_CSS_FILE_LOCATION}pods/00000000000000000143/posts/ && \
    rm -r 10* 27* 48* 61* 68* 89*


# Serve the pods as SolidBench does. SolidBench itself is not used since its v2.2.1 fails to start the server.
FROM node:26 AS runner

RUN npm install --global @solid/community-server@7.3.1

WORKDIR /usr/src/app

ADD https://raw.githubusercontent.com/SolidBench/SolidBench.js/v2.2.1/templates/server-config.json ./
COPY --from=builder /usr/src/app/out-fragments/ out-fragments/

ENTRYPOINT ["community-solid-server", "--config", "server-config.json"]
CMD ["--rootFilePath", "out-fragments/http/localhost_3000/"]
