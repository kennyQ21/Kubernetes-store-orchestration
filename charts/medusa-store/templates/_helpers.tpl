{{/*
Common labels
*/}}
{{- define "medusa-store.labels" -}}
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/part-of: store-platform
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
store-name: {{ .Values.storeName }}
{{- end }}

{{/*
Selector labels for a component
*/}}
{{- define "medusa-store.selectorLabels" -}}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}

{{/*
Full name helper
*/}}
{{- define "medusa-store.fullname" -}}
{{- .Values.storeName | trunc 63 | trimSuffix "-" }}
{{- end }}

{{/*
Generate a random password if not specified
*/}}
{{- define "medusa-store.dbPassword" -}}
{{- if .Values.postgresql.password }}
{{- .Values.postgresql.password }}
{{- else }}
{{- randAlphaNum 24 }}
{{- end }}
{{- end }}

{{- define "medusa-store.jwtSecret" -}}
{{- if .Values.medusa.env.jwtSecret }}
{{- .Values.medusa.env.jwtSecret }}
{{- else }}
{{- randAlphaNum 32 }}
{{- end }}
{{- end }}

{{- define "medusa-store.cookieSecret" -}}
{{- if .Values.medusa.env.cookieSecret }}
{{- .Values.medusa.env.cookieSecret }}
{{- else }}
{{- randAlphaNum 32 }}
{{- end }}
{{- end }}
