import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import 'clinic_api.dart';
import 'clinic_ui.dart';
import 'models.dart';

class ServiceQueue extends StatefulWidget {
  const ServiceQueue({super.key, required this.api, required this.online});

  final ClinicApi api;
  final bool online;

  @override
  State<ServiceQueue> createState() => _ServiceQueueState();
}

class _ServiceQueueState extends State<ServiceQueue> {
  late Stream<({List<ActiveService> services, bool fresh})> stream;
  bool working = false;

  @override
  void initState() {
    super.initState();
    stream = widget.api.watchActiveServices();
  }

  @override
  void didUpdateWidget(ServiceQueue oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.online && !oldWidget.online) {
      stream = widget.api.watchActiveServices();
    }
  }

  String price(ActiveService service) => NumberFormat.currency(
    locale: Localizations.localeOf(context).toString(),
    name: 'EGP',
    symbol: Localizations.localeOf(context).languageCode == 'ar'
        ? 'ج.م.'
        : 'EGP',
    decimalDigits: service.price % 100 == 0 ? 0 : 2,
  ).format(service.price / 100);

  Future<void> collect(ActiveService service) async {
    if (working || !widget.online) return;
    final strings = context.text;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(strings.confirmServicePayment),
        content: Text(
          '${service.patientName}\n${service.name}\n${price(service)}',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: Text(strings.cancelServicePayment),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialogContext, true),
            child: Text(strings.markServicePaid),
          ),
        ],
      ),
    );
    if (!mounted || confirmed != true || !widget.online) return;
    setState(() => working = true);
    var message = strings.servicePaymentRecorded;
    try {
      await widget.api.recordServicePayment(service);
    } on ServiceChanged {
      message = strings.serviceChanged;
    } catch (_) {
      message = strings.servicePaymentFailed;
    } finally {
      if (mounted) {
        setState(() => working = false);
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(message)));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final strings = context.text;
    if (!widget.online) {
      return Center(child: Text(strings.servicePaymentsNeedConnection));
    }
    return StreamBuilder(
      stream: stream,
      builder: (context, snapshot) {
        if (snapshot.hasError) {
          return Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(strings.activeServicesLoadFailed),
                TextButton(
                  onPressed: () =>
                      setState(() => stream = widget.api.watchActiveServices()),
                  child: Text(strings.retry),
                ),
              ],
            ),
          );
        }
        final data = snapshot.data;
        if (data == null ||
            snapshot.connectionState == ConnectionState.waiting) {
          return const Center(child: CircularProgressIndicator());
        }
        if (!data.fresh) {
          return Center(child: Text(strings.servicePaymentsNeedConnection));
        }
        if (data.services.isEmpty) {
          return Center(child: Text(strings.noActiveServices));
        }
        return ListView.builder(
          padding: const EdgeInsets.all(12),
          itemCount: data.services.length,
          itemBuilder: (context, index) {
            final service = data.services[index];
            return Card(
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      service.patientName,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    Text(service.name),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 12,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(
                          price(service),
                          style: Theme.of(context).textTheme.titleSmall,
                        ),
                        FilledButton(
                          onPressed: working ? null : () => collect(service),
                          child: Text(strings.markServicePaid),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }
}
