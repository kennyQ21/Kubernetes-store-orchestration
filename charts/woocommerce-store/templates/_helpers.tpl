{{- define "woo-store.fullname" -}}
{{- .Values.storeName | trunc 63 | trimSuffix "-" }}
{{- end }}

{{- define "woo-store.labels" -}}
app.kubernetes.io/managed-by: {{ .Release.Service }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/part-of: store-platform
store-name: {{ .Values.storeName }}
store-engine: woocommerce
{{- end }}

{{- define "woo-store.selectorLabels" -}}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/component: woocommerce-stub
{{- end }}
