<template>
    <v-container>
        <v-row justify="end">
            <v-col cols="auto">
                <v-btn @click="openInWindow" color="secondary" append-icon="mdi-open-in-new">
                    {{ $t('app.actions.openLogs') }}
                </v-btn>
            </v-col>
        </v-row>
        <v-row>
            <v-col cols="12" sm="12" md="12" style="height: max(320px, 100dvh - 320px);">
                <Logs :pipeline=pipeline :phase=phase :app=app :deploymentstrategy=deploymentstrategy :buildstrategy=buildstrategy logType="runlogs" height="600px"/>
            </v-col>
        </v-row>

    </v-container>
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import Logs from './logs.vue'

export default defineComponent({
    props: {
      pipeline: {
        type: String,
        default: "MISSING"
      },
      phase: {
        type: String,
        default: "MISSING"
      },
      app: {
        type: String,
        default: "new"
      },
      deploymentstrategy: {
        type: String,
        default: "docker"
      },
      buildstrategy: {
        type: String,
        default: "dockerfile"
      },
    },
    data: () => ({
    }),
    components: {
        Logs,
    },
    methods: {
        openInWindow() {
            window.open(`/popup/logs/${this.pipeline}/${this.phase}/${this.app}/${this.deploymentstrategy}/${this.buildstrategy}`, '_blank', 'popup=yes,location=no,height=1000,width=1000,scrollbars=yes,status=no');
        }
    },
});
</script>

<style lang="scss">

a:link { text-decoration: none;}
.v-icon.v-icon {
    vertical-align:inherit;
}
</style>