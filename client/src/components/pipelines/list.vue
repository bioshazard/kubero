<template>
    <v-container>
        <div class="pipeline-header">
            <Breadcrumbs :items="breadcrumbItems" />
            <v-btn color="primary"
                :disabled="kubero.kubernetesVersion == 'unknown' || !authStore.hasPermission('pipeline:write')"
                :to="{ name: 'Pipeline Form', params: { pipeline: 'new' }}"
            >{{ $t('pipeline.buttons.new') }}</v-btn>
        </div>

        <v-row v-if="(pipelines && pipelines.length < 1) && kubero.kubernetesVersion != 'unknown'" class="delay-visible-enter-active">
            <v-alert
                color="info"
                icon="mdi-star-outline"
                            width="100%"
                            variant="tonal"
                            prominent
                            closable
                >
                If you find Kubero useful, please consider starring the project 
                <a href="https://github.com/kubero-dev/kubero" target="_blank">on GitHub</a>. 
                Your support contributes to the project's growth and development.
            </v-alert>
            <v-col cols="12" style="text-align: center;">
                <img src="/img/empty.svg" alt="Empty" class="empty" width="100%" style="max-width: 500px; filter: invert(39%) sepia(47%) saturate(584%) hue-rotate(228deg) brightness(95%) contrast(80%);">

                <h1 style="font-size: 3em;">👋 Welcome to Kubero!</h1>
                <p>Congratulations on successfully installing Kubero! We're glad to have you on board.</p>
                <br>

                <v-btn
                elevation="2"
                color="primary"
                :to="{ name: 'Pipeline Form', params: { pipeline: 'new' }}"
                >Create your first pipeline</v-btn>
            </v-col>
        </v-row>
        <v-row v-if="kubero.kubernetesVersion == 'unknown'">
            <v-alert
                type="error"
                prominent
                title="Kubernetes Connection Error"
                variant="tonal"
                >
                <p>Kubero can't reach your kubernetes cluster. Please proceed with the setup to continue.</p>

                <v-btn
                color="success"
                class="mt-4"
                :to="{ name: 'Setup', params: { step: '1' }}"
                >Start Setup</v-btn>
            </v-alert>
        </v-row>

        <div v-for="item in pipelines" :key="item.name" :id="item.name">
            <div class="pipeline-row">
                <router-link class="pipeline-link" :to="{ name: 'Pipeline Apps', params: { pipeline: item.name } }">
                    <img :src="item.git.repository.admin ? '/img/icons/hexagon3.svg' : '/img/icons/hexagon3-empty-bold-tp.svg'"
                         alt="" width="36" height="36">
                    <div class="pipeline-name">
                        <h3>{{ item.name }}</h3>
                        <v-chip v-for="team in item.access?.teams" :key="team" size="small" prepend-icon="mdi-account-group">
                            {{ team }}
                        </v-chip>
                        <p v-if="item.git.repository.admin && item.git.repository.description">{{ item.git.repository.description }}</p>
                    </div>
                    <div class="pipeline-phases">
                        <template v-for="phase in item.phases" :key="phase.name">
                            <v-chip v-if="item.git.repository.admin || phase.name !== 'review'"
                                    label size="small" :color="phase.enabled ? 'success' : ''">
                                <v-icon v-if="phase.name === 'review'" icon="mdi-eye-refresh-outline" start />
                                {{ $te('pipeline.phases.' + phase.name) ? $t('pipeline.phases.' + phase.name) : phase.name }}
                            </v-chip>
                        </template>
                    </div>
                </router-link>
                <div class="pipeline-buttons" v-if="authStore.hasPermission('pipeline:write')">
                    <v-btn icon="mdi-pencil" color="primary" variant="text"
                        :aria-label="$t('pipeline.buttons.edit') + ' ' + item.name"
                        :to="{ name: 'Pipeline Form', params: { pipeline: item.name }}" />
                    <v-btn icon="mdi-delete-outline" variant="text"
                        :aria-label="$t('pipeline.buttons.delete') + ' ' + item.name"
                        @click="deletePipeline(item.name)" />
                </div>
            </div>
            <v-divider />
        </div>
    </v-container>
</template>

<script lang="ts">
import axios from "axios";
import { ref, defineComponent } from 'vue'
import Breadcrumbs from "../breadcrumbs.vue";
import { dashboardSocket } from '../../socket.io'
import { useKuberoStore } from '../../stores/kubero'
import { mapState } from 'pinia'
import Swal from 'sweetalert2';
import { useAuthStore } from '../../stores/auth'
const authStore = useAuthStore();

type Pipeline = {
    name: string,
    domain: string,
    buildpacks: any,
    reviewapps?: boolean,
    access?: {
        teams: string[],
        //users: string[],
    },
    git: {
        repository: {
            admin: boolean,
            description: string,
            clone_url: string,
            ssh_url: string,
        }
    },
    phases: {
        name: string,
        enabled: boolean,
    }[]
}

const socket = dashboardSocket();

socket.on('updatePipeline', (instances: any) => {
    //console.log("updatedPipelines", instances);
    loadPipelinesList();
});

const pipelines = ref([] as Pipeline[]);
function loadPipelinesList() {
    axios.get(`/api/pipelines`)
    .then(response => {
        pipelines.value = response.data.items;
    })
    .catch(error => {
        console.log(error);
    });
}

export default defineComponent({
    name: 'Pipelines List',
    setup() {
        return {
            authStore,
            pipelines,
            socket,
        }
    },
    mounted() {
        loadPipelinesList();
    },
    components: {
        Breadcrumbs,
    },
    data () { return {
        breadcrumbItems: [
            {
                title: 'Dashboard.Pipelines',
                disabled: true,
                href: '/',
            }
        ],
    }},
    computed: {
      ...mapState(useKuberoStore, ['kubero']),
    },
    methods: {
      deletePipeline(pipeline: string) {

        Swal.fire({
            title: "Delete Pipeline ”" + pipeline + "” ?",
            text: "Do you want to delete this pipeline? This action cannot be undone. It will delete all the apps and data associated with this pipeline.",
            icon: "question",
            showCancelButton: true,
            confirmButtonText: "Delete",
            cancelButtonText: "Cancel",
            confirmButtonColor: "rgb(var(--v-theme-kubero))",
            background: "rgb(var(--v-theme-cardBackground))",
            /*background: "rgb(var(--v-theme-on-surface-variant))",*/
            color: "rgba(var(--v-theme-on-background),var(--v-high-emphasis-opacity));",
        })
        .then((result) => {
            if (result.isConfirmed) {
                const element = document.querySelector(`#${pipeline}`) as HTMLElement;
                if (element) {
                    element.style.display = "none";
                }

                axios.delete(`/api/pipelines/${pipeline}`)
                .then(response => {
                    //console.log(response);
                    //this.loadPipelinesList(); //reload not needed?
                })
                .catch(error => {
                    console.log(error);
                });
            }
            return;
        });

      },
      editPipeline(pipeline: string) {
        this.$router.push({ name: 'Edit Pipeline', params: { name: pipeline } });
      },
    },
});
</script>

<style lang="scss">
.delay-visible-enter-active {
    opacity: 0;
    animation: fadeIn 2s;
    animation-delay: 1s;
    animation-fill-mode: forwards;
}
@keyframes fadeIn {
    from { opacity: 0; }
    to { opacity: 1; }
}
button:where(.swal2-styled)  {
    color: #FFF !important;
}

</style>
<style scoped>
.pipeline-header, .pipeline-row, .pipeline-buttons, .pipeline-phases {
  display: flex;
  align-items: center;
  gap: 8px;
}
.pipeline-header { justify-content: space-between; flex-wrap: wrap; margin-bottom: 12px; }
.pipeline-header .crumbs { margin-bottom: 0; }
.pipeline-link {
  display: grid;
  flex: 1;
  min-width: 0;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 8px 16px;
  padding-block: 18px;
  color: inherit;
  overflow-wrap: anywhere;
}
.pipeline-name p { font-size: .9rem; }
.pipeline-phases { flex-wrap: wrap; }
.pipeline-buttons { gap: 0; }
@media (max-width: 959.98px) {
  .pipeline-row { align-items: start; }
  .pipeline-link { grid-template-columns: auto minmax(0, 1fr); gap: 8px; }
  .pipeline-name h3 { font-size: 1.1rem; }
  .pipeline-phases { grid-column: 2; }
  .pipeline-buttons { padding-top: 12px; }
  .pipeline-buttons .v-btn { width: 44px; height: 44px; }
}
</style>
