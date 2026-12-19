<template>
    <div>
        <v-container class="pipeline-toolbar">
            <Breadcrumbs :items="breadcrumbItems" />
            <v-btn
                color="primary"
                :disabled="!authStore.hasPermission('pipeline:write')"
                :to="{ name: 'Pipeline Form', params: { pipeline } }"
            >{{ $t('pipeline.buttons.edit') }}</v-btn>
        </v-container>
        <v-container fluid>
            <v-row>
                <v-col v-for="phase in activePhases" :key="phase.name" class="phase" cols="12"
                       :sm="activePhases.length > 1 ? 6 : 12"
                       :lg="activePhases.length > 3 ? 3 : activePhases.length === 3 ? 4 : 6">
                    <h4 class="text-uppercase ml-1">
                        {{ $te('pipeline.phases.' + phase.name) ? $t('pipeline.phases.' + phase.name) : phase.name }}
                    </h4>
                    <v-chip class="ma-1" label size="small" prepend-icon="mdi-kubernetes">{{ phase.context }}</v-chip>
                    <Appcard v-for="app in phase.apps" :key="app.name"
                             :pipeline="pipeline" :phase="phase.name" :app="app" />
                    <template v-if="phase.name === 'review'">
                        <PRcard v-for="pr in pullrequests" :key="pr.number" :pipeline="pipeline" :pullrequest="pr" />
                    </template>
                    <v-btn class="mt-4 add-app" variant="tonal" prepend-icon="mdi-plus" color="primary"
                           :disabled="!authStore.hasPermission('app:write')"
                           :to="{ name: 'App Form', params: { phase: phase.name, pipeline, app: 'new' } }">
                        {{ $t('app.form.createNewApp', { pipeline }) }}
                    </v-btn>
                </v-col>
            </v-row>
        </v-container>
    </div>
</template>

<script lang="ts">
import axios from "axios";
import Appcard from "./appcard.vue";
import PRcard from "./prcard.vue";
import Breadcrumbs from "../breadcrumbs.vue";
import { dashboardSocket } from '../../socket.io'
import { useAuthStore } from '../../stores/auth'
const authStore = useAuthStore();

import { reactive, ref, defineComponent } from 'vue'

type Phase = {
    name: string,
    context: string,
    enabled: boolean,
    apps: Array<App>,
}

type App = {
    name: string,
    enabled: boolean,
    autodeploy: boolean,
}

type Git = {
    ssh_url: string,
    provider: string,
}

type Pullrequest = {
    number: number,
    branch: string,
    title: string,
    ssh_url: string,
    created_at: string,
    updated_at: string,
}
const socket = dashboardSocket();

const phases = ref([] as Array<Phase>);
const reviewapps = ref(false);
const git = reactive({} as Git);
const pullrequests = ref([] as Array<Pullrequest>);
const pipeline = ref("");


async function loadPipeline() {
    axios.get('/api/pipelines/' + pipeline.value + '/apps')
    .then(response => {
        //console.log("loadPipeline Phases", response.data.phases);
        phases.value = response.data.phases;
        reviewapps.value = response.data.reviewapps;
        git.ssh_url = response.data.git.repository.ssh_url;
        git.provider = response.data.git.provider;
        if (reviewapps.value) {
            loadPullrequests();
        }
        return response.data.phases;
    })
    .catch(error => {
        console.log(error);
    });
}

async function loadPullrequests() {
    if (git.provider == "") {
        return;
    }

    const gitrepoB64 = btoa(git.ssh_url);

    axios.get('/api/repo/'+git.provider+'/' + gitrepoB64 + '/pullrequests')
    .then(response => {

        pullrequests.value = [] as Array<Pullrequest>;

        // iterate over response.data and search in phases[0].name for a match
        // if not found, add the pullrequest to the phase.apps array
        response.data.forEach((pr: Pullrequest) => {
            let found = false;
            phases.value[0].apps.forEach((app: App) => {
                console.log(app.name, pr.branch);
                if (app.name == pr.branch) {
                    found = true;
                }
            });
            if (!found) {
                pullrequests.value.push(pr);
            }
        });

        //pullrequests.value = response.data;
        return response.data;
    })
    .catch(error => {
        console.log(error);
    });
}

export default defineComponent({
    setup(props) {
        pipeline.value = props.pipeline;
        return {
            phases,
            reviewapps,
            git,
            pullrequests,
            pipeline,
            authStore,
        }
    },
    mounted() {
        loadPipeline();
        socket.on('deleteApp', this.scheduleRefresh);
        socket.on('updatedApps', this.scheduleRefresh);
    },
    unmounted() {
        clearTimeout(this.refreshTimer);
        socket.off('deleteApp', this.scheduleRefresh);
        socket.off('updatedApps', this.scheduleRefresh);

        // empty the phases array
        phases.value = [] as Array<Phase>;
        pullrequests.value = [] as Array<Pullrequest>;
    },
    props: {
      pipeline: {
        type: String,
        default: "MISSING"
      },
    },
    data () {return {
        refreshTimer: 0,
        breadcrumbItems: [
            {
                title: 'Dashboard.Pipelines',
                disabled: false,
                to: { name: 'Pipelines', params: {}}
            },
            {
                title: 'Pipeline.'+this.pipeline,
                disabled: true,
                to: { name: 'Pipeline Apps', params: { pipeline: this.pipeline }}
            }
        ],
        reviewapps: false,
        //phases: [] as Array<Phase>,
        git: {
            ssh_url: "",
            provider: ""
        },
        //pullrequests: [] as Array<Pullrequest>,
    }},
    computed: {
        activePhases() {
            let phases = [] as Array<Phase>;
            if (this.phases) {
                this.phases.forEach((phase: Phase) => {
                    if (phase.enabled) {
                        phases.push(phase);
                    }
                });
            }
            return phases;
        }
    },
    components: {
        PRcard,
        Appcard,
        Breadcrumbs,
    },
    
    methods: {
        scheduleRefresh() {
            clearTimeout(this.refreshTimer);
            this.refreshTimer = window.setTimeout(loadPipeline, 1000);
        },
        loadPipeline,
        loadPullrequests,
    },
})
</script>
<style scoped>
.pipeline-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.pipeline-toolbar .crumbs { margin: 0; }
.phase { min-width: 0; }
.add-app { display: flex; max-width: 100%; }
@media (max-width: 599.98px) {
  .pipeline-toolbar { padding-bottom: 0; }
  .pipeline-toolbar > .v-btn { margin-inline-start: auto; }
  .phase h4 { display: inline-block; font-size: .9rem; margin-inline-end: 6px; }
  .add-app { width: 100%; }
}
</style>
